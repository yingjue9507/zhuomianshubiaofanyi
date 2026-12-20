import { BrowserWindow, screen } from 'electron'
import type { PanelState } from '../../shared/types'
import { loadPage, preloadPath } from './util'

const WIN_W = 440
const WIN_H = 680

/**
 * 主翻译框 / 原型控制面板：无边框、圆角、关闭只隐藏。
 */
export class PanelWindow {
  readonly win: BrowserWindow
  private loaded = false
  private quitting = false

  constructor(private getState: () => PanelState) {
    this.win = new BrowserWindow({
      width: WIN_W,
      height: WIN_H,
      useContentSize: true,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      show: false,
      resizable: false,
      maximizable: false,
      minimizable: true,
      fullscreenable: false,
      skipTaskbar: false,
      hasShadow: true,
      title: '指译应用',
      webPreferences: {
        preload: preloadPath(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    this.win.setMenu(null)
    this.win.on('close', (e) => {
      if (!this.quitting) {
        e.preventDefault()
        this.win.hide()
      }
    })
    this.win.webContents.on('did-finish-load', () => {
      this.loaded = true
      this.push()
    })
    loadPage(this.win, 'panel')
  }

  allowClose(): void {
    this.quitting = true
  }

  show(prefill?: string): void {
    if (!this.win.isVisible()) {
      const display = screen.getPrimaryDisplay()
      const wa = display.workArea
      this.win.setBounds({
        x: Math.round(wa.x + wa.width - WIN_W - 20),
        y: Math.round(wa.y + wa.height - WIN_H - 20),
        width: WIN_W,
        height: WIN_H
      })
    }
    this.win.show()
    this.win.focus()
    this.push()
    if (prefill !== undefined) {
      this.win.webContents.send('panel:prefill', prefill)
    }
  }

  hide(): void {
    this.win.hide()
  }

  isVisible(): boolean {
    return this.win.isVisible()
  }

  push(): void {
    if (!this.loaded || this.win.isDestroyed()) return
    try {
      this.win.webContents.send('panel:state', this.getState())
    } catch {
      // ignore
    }
  }
}
