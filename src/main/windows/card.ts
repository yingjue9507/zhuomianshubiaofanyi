import { BrowserWindow, screen } from 'electron'
import type { CardAction, CardPayload } from '../../shared/types'
import { loadPage, preloadPath } from './util'

export interface CardCallbacks {
  onAction(action: CardAction): void
  onPointer(inside: boolean): void
  onHidden(force: boolean): void
}

const OFFSET_X = 16
const OFFSET_Y = 20

/**
 * 悬停结果卡片窗口：无边框、透明、不抢焦点、常驻隐藏。
 */
export class CardWindow {
  readonly win: BrowserWindow
  visible = false
  pinned = false
  pointerInside = false

  private payload: CardPayload | null = null
  private cursor = { x: 0, y: 0 }
  private size = { w: 340, h: 150 }
  private loaded = false
  private queued: CardPayload | null = null

  constructor(private cb: CardCallbacks) {
    this.win = new BrowserWindow({
      width: this.size.w,
      height: this.size.h,
      useContentSize: true,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      hasShadow: false,
      roundedCorners: false,
      title: '指译卡片',
      webPreferences: {
        preload: preloadPath(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    })
    this.win.setAlwaysOnTop(true, 'pop-up-menu')
    this.win.setMenu(null)
    this.win.webContents.on('did-finish-load', () => {
      this.loaded = true
      if (this.queued) {
        this.win.webContents.send('card:update', this.queued)
        this.queued = null
      }
    })
    loadPage(this.win, 'card')
  }

  current(): CardPayload | null {
    return this.payload
  }

  cursorPhysical(): { x: number; y: number } {
    return { ...this.cursor }
  }

  /**
   * 显示或更新卡片。cursorPhysical 为空时沿用上次位置。
   */
  showAt(payload: CardPayload, cursorPhysical?: { x: number; y: number }): void {
    if (cursorPhysical) this.cursor = { x: cursorPhysical.x, y: cursorPhysical.y }
    // 悬停“翻译中”小标记先用小尺寸，页面测量后会再精确调整
    if (payload.status === 'loading' && payload.mode === 'hover') {
      this.size = { w: 280, h: 52 }
    }
    const next: CardPayload = { ...payload, pinned: this.pinned }
    this.payload = next
    this.reposition()
    if (!this.visible) {
      this.win.showInactive()
      this.visible = true
    }
    if (this.loaded) {
      this.win.webContents.send('card:update', next)
    } else {
      this.queued = next
    }
  }

  hide(force: boolean): void {
    if (this.pinned && !force) return
    const wasVisible = this.visible
    this.pinned = false
    this.pointerInside = false
    if (wasVisible) {
      this.visible = false
      this.win.hide()
    }
    if (wasVisible || force) this.cb.onHidden(force)
  }

  setPinned(v: boolean): void {
    this.pinned = v
    if (this.payload) {
      this.payload = { ...this.payload, pinned: v }
      this.send(this.payload)
    }
  }

  setSize(w: number, h: number): void {
    const nw = Math.max(80, Math.min(420, Math.round(w)))
    const nh = Math.max(30, Math.min(360, Math.round(h)))
    if (nw === this.size.w && nh === this.size.h) return
    this.size = { w: nw, h: nh }
    if (this.visible) this.reposition()
  }

  /** 卡片窗口的物理像素矩形（用于指针命中判断）。 */
  physicalBounds(): { x: number; y: number; w: number; h: number } {
    const b = this.win.getBounds()
    try {
      const r = screen.dipToScreenRect(this.win, b)
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    } catch {
      return { x: b.x, y: b.y, w: b.width, h: b.height }
    }
  }

  containsPhysical(x: number, y: number): boolean {
    if (!this.visible) return false
    const r = this.physicalBounds()
    return x >= r.x - 2 && x <= r.x + r.w + 2 && y >= r.y - 2 && y <= r.y + r.h + 2
  }

  private send(p: CardPayload): void {
    if (this.loaded) this.win.webContents.send('card:update', p)
    else this.queued = p
  }

  private reposition(): void {
    if (!this.payload && !this.visible) return
    let dip = { x: this.cursor.x, y: this.cursor.y }
    try {
      dip = screen.screenToDipPoint({ x: this.cursor.x, y: this.cursor.y })
    } catch {
      // 保底：按 DIP 处理
    }
    const display = screen.getDisplayNearestPoint({ x: Math.round(dip.x), y: Math.round(dip.y) })
    const wa = display.workArea
    const w = this.size.w
    const h = this.size.h
    let x = dip.x + OFFSET_X
    let y = dip.y + OFFSET_Y
    if (x + w > wa.x + wa.width - 4) x = dip.x - w - OFFSET_X
    if (y + h > wa.y + wa.height - 4) y = dip.y - h - 14
    x = Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - w - 4))
    y = Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - h - 4))
    this.win.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: h })
  }
}
