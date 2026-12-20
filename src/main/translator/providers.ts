import type { ProviderName } from '../../shared/types'
import { isShortPhrase } from '../hover/text'

export interface ProviderContext {
  text: string
  /** 单词或 ≤3 个词的短语 */
  isShort: boolean
}

export interface ProviderOutput {
  text: string
  phonetic?: string
  pos?: string[]
  meanings?: string[]
}

export interface Provider {
  name: ProviderName
  run(ctx: ProviderContext, signal: AbortSignal): Promise<ProviderOutput>
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text()
  if (!text || text.trim().startsWith('<')) throw new Error('html response')
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('bad json')
  }
}

/** 有道 aidemo（主在线通道） */
export const youdaoProvider: Provider = {
  name: 'youdao',
  async run(ctx, signal) {
    const res = await fetch('https://aidemo.youdao.com/trans', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': UA
      },
      body: new URLSearchParams({ q: ctx.text, from: 'en', to: 'zh-CHS' }).toString(),
      signal
    })
    if (!res.ok) throw new Error('http ' + res.status)
    const data = await readJson(res)
    if (String(data.errorCode) !== '0') throw new Error('errorCode ' + String(data.errorCode))
    const translation = Array.isArray(data.translation)
      ? (data.translation as unknown[]).filter((x): x is string => typeof x === 'string')
      : []
    const outText = translation.join('\n').trim()
    if (!outText) throw new Error('empty translation')
    const out: ProviderOutput = { text: outText }
    const basic = data.basic as Record<string, unknown> | undefined
    if (basic && typeof basic === 'object') {
      if (typeof basic.phonetic === 'string' && basic.phonetic) out.phonetic = basic.phonetic
      if (Array.isArray(basic.explains)) {
        out.meanings = (basic.explains as unknown[]).filter((x): x is string => typeof x === 'string')
      }
    }
    return out
  }
}

/** MyMemory（备用，匿名每天 5000 字符，q ≤ 500 字节） */
export const myMemoryProvider: Provider = {
  name: 'mymemory',
  async run(ctx, signal) {
    if (Buffer.byteLength(ctx.text, 'utf8') > 500) throw new Error('text too long for mymemory')
    const url =
      'https://api.mymemory.translated.net/get?q=' +
      encodeURIComponent(ctx.text) +
      '&langpair=' +
      encodeURIComponent('en|zh-CN')
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal })
    if (!res.ok) throw new Error('http ' + res.status)
    const data = await readJson(res)
    if (String(data.responseStatus) !== '200') throw new Error('responseStatus ' + String(data.responseStatus))
    if (data.quotaFinished === true) throw new Error('quota finished')
    const rd = data.responseData as Record<string, unknown> | undefined
    const t = rd && typeof rd.translatedText === 'string' ? rd.translatedText.trim() : ''
    if (!t) throw new Error('empty translation')
    if (/MYMEMORY WARNING/i.test(t)) throw new Error('quota warning')
    return { text: t }
  }
}

/** Google gtx（海外网络备用，默认关闭） */
export const googleProvider: Provider = {
  name: 'google',
  async run(ctx, signal) {
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=' +
      encodeURIComponent(ctx.text)
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal })
    if (!res.ok) throw new Error('http ' + res.status)
    const data = (await readJsonArray(res)) as unknown[]
    const segs = Array.isArray(data[0]) ? (data[0] as unknown[]) : []
    const parts: string[] = []
    for (const seg of segs) {
      if (Array.isArray(seg) && typeof seg[0] === 'string') parts.push(seg[0])
    }
    const t = parts.join('').trim()
    if (!t) throw new Error('empty translation')
    return { text: t }
  }
}

async function readJsonArray(res: Response): Promise<unknown[]> {
  const text = await res.text()
  if (!text || text.trim().startsWith('<')) throw new Error('html response')
  try {
    const v = JSON.parse(text)
    if (!Array.isArray(v)) throw new Error('not array')
    return v as unknown[]
  } catch (e) {
    if ((e as Error).message === 'not array') throw e
    throw new Error('bad json')
  }
}

/** 百度 sug（仅单词/短语补充） */
export const baiduProvider: Provider = {
  name: 'baidu',
  async run(ctx, signal) {
    if (!isShortPhrase(ctx.text, 3)) throw new Error('baidu sug only for short text')
    const res = await fetch('https://fanyi.baidu.com/sug', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': UA,
        Referer: 'https://fanyi.baidu.com/',
        Origin: 'https://fanyi.baidu.com'
      },
      body: new URLSearchParams({ kw: ctx.text }).toString(),
      signal
    })
    if (!res.ok) throw new Error('http ' + res.status)
    const data = await readJson(res)
    if (Number(data.errno) !== 0) throw new Error('errno ' + String(data.errno))
    const items = Array.isArray(data.data) ? (data.data as Array<Record<string, unknown>>) : []
    const vs = items
      .map((d) => (d && typeof d.v === 'string' ? d.v.trim() : ''))
      .filter((v) => v.length > 0)
    if (vs.length === 0) throw new Error('empty translation')
    return { text: vs[0], meanings: vs }
  }
}

export const ALL_PROVIDERS: Record<Exclude<ProviderName, 'local-dict'>, Provider> = {
  youdao: youdaoProvider,
  mymemory: myMemoryProvider,
  google: googleProvider,
  baidu: baiduProvider
}
