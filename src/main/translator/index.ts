import type { Mode, ProviderName, Settings, TranslateResult } from '../../shared/types'
import { isShortPhrase } from '../hover/text'
import { ALL_PROVIDERS, type Provider } from './providers'

export class TranslateError extends Error {
  constructor(
    message: string,
    public detail?: string
  ) {
    super(message)
    this.name = 'TranslateError'
  }
}

interface Health {
  fails: number
  cooldownUntil: number
  lastOkAt: number
  lastError: string
}

const CACHE_MAX = 500
const COOLDOWN_MS = 60_000
const FAIL_THRESHOLD = 2

type OnlineName = Exclude<ProviderName, 'local-dict'>

/**
 * 翻译服务层：通道链（有道 → MyMemory → [Google] → 百度 sug）、健康冷却、缓存、请求去重。
 */
export class Translator {
  private cache = new Map<string, TranslateResult>()
  private inflight = new Map<string, Promise<TranslateResult>>()
  private health = new Map<OnlineName, Health>()

  constructor(
    private getSettings: () => Settings,
    private log: (kind: string, msg: string) => void
  ) {}

  healthSnapshot(): Record<string, { ok: boolean; cooldownLeftMs: number }> {
    const out: Record<string, { ok: boolean; cooldownLeftMs: number }> = {}
    const now = Date.now()
    for (const name of Object.keys(ALL_PROVIDERS) as OnlineName[]) {
      const h = this.health.get(name)
      const left = h && h.cooldownUntil > now ? h.cooldownUntil - now : 0
      out[name] = { ok: left === 0 && (h ? h.fails < FAIL_THRESHOLD : true), cooldownLeftMs: left }
    }
    return out
  }

  async translate(text: string, mode: Mode, signal?: AbortSignal): Promise<TranslateResult> {
    if (signal?.aborted) throw new TranslateError('已取消')
    const key = text.toLowerCase()
    const cacheOn = this.getSettings().translate.cache
    if (cacheOn) {
      const hit = this.cache.get(key)
      if (hit) {
        // LRU：移到末尾
        this.cache.delete(key)
        this.cache.set(key, hit)
        return { ...hit, cached: true }
      }
    }
    // 可取消的请求（悬停）不共享去重，便于指针移开时立即中止
    if (signal) return this.run(text, mode, signal)
    const running = this.inflight.get(key)
    if (running) return running
    const p = this.run(text, mode).finally(() => this.inflight.delete(key))
    this.inflight.set(key, p)
    return p
  }

  private chain(s: Settings, isShort: boolean): Provider[] {
    let order: OnlineName[]
    if (s.translate.provider === 'auto') {
      // 2026-12-20 实测：有道 aidemo 返回 401（已失效）→ 放到最后；MyMemory 可用；百度 sug 适合单词
      order = []
      if (s.translate.enableGoogle) order.push('google')
      if (isShort) order.push('baidu')
      order.push('mymemory', 'youdao')
      if (!isShort) order.push('baidu')
    } else if (s.translate.provider === 'local-dict') {
      order = []
    } else {
      order = [s.translate.provider as OnlineName]
    }
    return order.map((n) => ALL_PROVIDERS[n]).filter((p): p is Provider => !!p)
  }

  private async run(text: string, mode: Mode, outer?: AbortSignal): Promise<TranslateResult> {
    if (outer?.aborted) throw new TranslateError('已取消')
    const s = this.getSettings()
    const t0 = Date.now()
    const totalBudget = mode === 'hover' ? 2500 : 8000
    const isShort = isShortPhrase(text, 3)
    const ctx = { text, isShort }
    const now = Date.now()
    const candidates = this.chain(s, isShort).filter((p) => {
      // 百度 sug 只处理短文本，跳过不算失败
      if (p.name === 'baidu' && !isShort) return false
      const h = this.health.get(p.name as OnlineName)
      if (h && h.cooldownUntil > now) return false
      return true
    })

    let lastDetail = ''
    for (const p of candidates) {
      if (outer?.aborted) throw new TranslateError('已取消')
      const used = Date.now() - t0
      if (used >= totalBudget) break
      const remaining = totalBudget - used
      const per = Math.max(600, Math.min(mode === 'hover' ? 2200 : 6000, remaining))
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), per)
      const onOuterAbort = (): void => ctrl.abort()
      outer?.addEventListener('abort', onOuterAbort, { once: true })
      try {
        const out = await p.run(ctx, ctrl.signal)
        clearTimeout(timer)
        outer?.removeEventListener('abort', onOuterAbort)
        this.markOk(p.name as OnlineName)
        const result: TranslateResult = {
          original: text,
          text: out.text,
          provider: p.name,
          phonetic: out.phonetic,
          meanings: out.meanings,
          cached: false,
          elapsedMs: Date.now() - t0
        }
        if (s.translate.cache) this.putCache(text.toLowerCase(), result)
        return result
      } catch (e) {
        clearTimeout(timer)
        outer?.removeEventListener('abort', onOuterAbort)
        // 外部取消（指针移开/超时保护）不计入通道失败
        if (outer?.aborted) throw new TranslateError('已取消')
        const detail = ctrl.signal.aborted ? 'timeout' : (e as Error).message || 'error'
        lastDetail = `${p.name}: ${detail}`
        this.markFail(p.name as OnlineName, detail)
        this.log('translate', `通道 ${p.name} 失败（${detail}）`)
      }
    }
    if (outer?.aborted) throw new TranslateError('已取消')
    throw new TranslateError('翻译服务暂不可用，请检查网络', lastDetail)
  }

  private putCache(key: string, result: TranslateResult): void {
    this.cache.set(key, result)
    if (this.cache.size > CACHE_MAX) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
  }

  private markOk(name: OnlineName): void {
    this.health.set(name, { fails: 0, cooldownUntil: 0, lastOkAt: Date.now(), lastError: '' })
  }

  private markFail(name: OnlineName, detail: string): void {
    const h = this.health.get(name) || { fails: 0, cooldownUntil: 0, lastOkAt: 0, lastError: '' }
    h.fails += 1
    h.lastError = detail
    if (h.fails >= FAIL_THRESHOLD) {
      h.cooldownUntil = Date.now() + COOLDOWN_MS
      h.fails = 0
    }
    this.health.set(name, h)
  }
}
