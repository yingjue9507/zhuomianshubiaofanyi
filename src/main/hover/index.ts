import type { HelperClient, HelperEvent } from '../helper'
import type { Settings } from '../../shared/types'
import { clampForHover, isEnglishLike, normalizeText } from './text'

export interface HoverDeps {
  helper: HelperClient
  settings: () => Settings
  log: (kind: string, msg: string) => void
  isCardVisible: () => boolean
  isCardPinned: () => boolean
  isPointerOnCard: (x: number, y: number) => boolean
  /** 取消进行中的悬停翻译并立即收起悬停卡片（固定卡片不受影响）。 */
  beginHover: () => void
  hideCard: (force: boolean) => void
  showResult: (text: string, pos: { x: number; y: number }, mode: 'hover') => void
  onStateChange: () => void
}

const MOVE_RESET_PX = 8
/** 指针在卡片锚点附近，视为仍停在原文上，不自动隐藏。 */
const STAY_NEAR_PX = 24

/**
 * 悬停调度：静止 delayMs → 收起旧卡片 → readText(UIA) → 英文占比 → 翻译并显示卡片。
 */
export class HoverController {
  enabled = false
  pointer = { x: 0, y: 0 }

  private pausedUntil = 0
  private pausedForever = false
  private ctrlDown = false
  private anchor: { x: number; y: number } | null = null
  private shownAnchor: { x: number; y: number } | null = null
  private triggerTimer: NodeJS.Timeout | null = null
  private hideTimer: NodeJS.Timeout | null = null
  private seq = 0

  constructor(private deps: HoverDeps) {}

  // ---------- 开关与暂停 ----------

  setEnabled(v: boolean): void {
    if (this.enabled === v) return
    this.enabled = v
    this.resetTrigger()
    if (!v && this.deps.isCardVisible() && !this.deps.isCardPinned()) this.deps.beginHover()
    this.deps.log('hover', v ? '悬停翻译已开启' : '悬停翻译已关闭')
    this.deps.onStateChange()
  }

  toggle(): void {
    this.setEnabled(!this.enabled)
  }

  pause(minutes: number | 'restart'): void {
    this.resetTrigger()
    if (this.deps.isCardVisible() && !this.deps.isCardPinned()) this.deps.beginHover()
    if (minutes === 'restart') {
      this.pausedForever = true
      this.pausedUntil = 0
    } else {
      this.pausedForever = false
      this.pausedUntil = Date.now() + minutes * 60_000
    }
    this.deps.log('hover', minutes === 'restart' ? '已暂停到重启' : `已暂停 ${minutes} 分钟`)
    this.deps.onStateChange()
  }

  resume(): void {
    this.pausedUntil = 0
    this.pausedForever = false
    this.deps.log('hover', '已恢复')
    this.deps.onStateChange()
  }

  isPaused(): boolean {
    if (this.pausedForever) return true
    return this.pausedUntil > Date.now()
  }

  pauseLabel(): string {
    if (this.pausedForever) return '已暂停到重启'
    if (this.pausedUntil > Date.now()) {
      const m = Math.ceil((this.pausedUntil - Date.now()) / 60_000)
      return `已暂停（剩余约 ${m} 分钟）`
    }
    return ''
  }

  // ---------- 事件 ----------

  handleEvent(ev: HelperEvent): void {
    switch (ev.event) {
      case 'mousemove':
        this.onMouseMove(Number(ev.x), Number(ev.y))
        break
      case 'mousedown':
      case 'mousewheel':
        this.resetTrigger()
        break
      case 'keydown':
        this.onKeyDown(String(ev.key))
        break
      case 'keyup':
        if (ev.key === 'Control') this.ctrlDown = false
        break
      default:
        break
    }
  }

  private active(): boolean {
    return this.enabled && !this.isPaused()
  }

  private onMouseMove(x: number, y: number): void {
    this.pointer = { x, y }
    const visible = this.deps.isCardVisible()
    const pinned = this.deps.isCardPinned()
    const overCard = visible && this.deps.isPointerOnCard(x, y)

    if (visible) {
      if (pinned || overCard) this.clearHideTimer()
      else if (!this.nearShownAnchor(x, y)) this.armHideTimer()
    }

    if (!this.active() || pinned || overCard || this.ctrlDown) return

    const a = this.anchor
    if (!a || Math.hypot(x - a.x, y - a.y) > MOVE_RESET_PX) {
      this.anchor = { x, y }
      this.clearTriggerTimer()
      this.seq++ // 丢弃旧位置未完成的请求
      this.armTriggerTimer()
    }
  }

  private nearShownAnchor(x: number, y: number): boolean {
    const sa = this.shownAnchor
    return !!sa && Math.hypot(x - sa.x, y - sa.y) <= STAY_NEAR_PX
  }

  private onKeyDown(key: string): void {
    if (key === 'Control') {
      this.ctrlDown = true
      return
    }
    if (key === 'Escape') {
      if (this.deps.isCardVisible()) this.deps.hideCard(true)
      return
    }
    if (key === 'Shift' || key === 'Alt' || key === 'Meta') return
    // 其他按键（打字）取消当前候选
    this.resetTrigger()
  }

  private armTriggerTimer(): void {
    if (this.triggerTimer) return
    const delay = this.deps.settings().hover.delayMs
    this.triggerTimer = setTimeout(() => {
      this.triggerTimer = null
      const p = this.pointer
      void this.trigger(p.x, p.y, this.seq)
    }, delay)
  }

  private clearTriggerTimer(): void {
    if (this.triggerTimer) {
      clearTimeout(this.triggerTimer)
      this.triggerTimer = null
    }
  }

  resetTrigger(): void {
    this.clearTriggerTimer()
    this.anchor = null
    this.seq++
  }

  // ---------- 卡片隐藏计时 ----------

  armHideTimer(): void {
    if (this.hideTimer) return
    const ms = this.deps.settings().hover.dismissMs
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null
      if (!this.deps.isCardVisible() || this.deps.isCardPinned()) return
      if (this.deps.isPointerOnCard(this.pointer.x, this.pointer.y)) return
      if (this.nearShownAnchor(this.pointer.x, this.pointer.y)) return
      this.deps.hideCard(false)
    }, ms)
  }

  clearHideTimer(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
  }

  /** 卡片窗口报告指针进入/离开。 */
  notifyCardPointer(inside: boolean): void {
    if (inside) this.clearHideTimer()
    else if (this.deps.isCardVisible()) this.armHideTimer()
  }

  onCardHidden(): void {
    this.clearHideTimer()
  }

  // ---------- 触发 ----------

  private async trigger(x: number, y: number, seq: number): Promise<void> {
    if (!this.active() || this.ctrlDown) return
    if (this.deps.isCardPinned() || this.deps.isPointerOnCard(x, y)) return
    const s = this.deps.settings()

    // 新位置：清掉旧的隐藏计时，取消上一个悬停翻译并立刻收起旧卡片/旧标记
    this.clearHideTimer()
    this.shownAnchor = { x, y }
    this.deps.beginHover()

    let text = ''
    let source = ''
    try {
      const r = await this.deps.helper.request<{ text: string; source: string }>(
        'readText',
        { x, y },
        300
      )
      if (r && r.text) {
        text = r.text
        source = r.source
      }
    } catch (e) {
      this.deps.log('hover', `UIA 取词失败（${(e as Error).message}）`)
    }
    if (seq !== this.seq || !this.active()) return

    if (!text) {
      // M3 下一阶段：此处改为截图 + OCR
      this.deps.log('hover', `(${x},${y}) 未取到文字（UIA 无结果，OCR 待接入）`)
      return
    }

    text = normalizeText(text)
    if (!text) return
    const ok = isEnglishLike(text, s.hover.minEnglishRatio)
    if (!ok) {
      this.deps.log('hover', `跳过（非英文）：${text.slice(0, 40)}`)
      return
    }
    text = clampForHover(text, 300)

    this.deps.log('hover', `命中（${source}）：${text.slice(0, 60)}`)
    this.deps.showResult(text, { x, y }, 'hover')
  }
}
