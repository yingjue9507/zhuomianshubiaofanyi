import { app, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'

export interface TrayActions {
  isHoverEnabled(): boolean
  isPaused(): boolean
  pauseLabel(): string
  onToggleHover(): void
  onPause30(): void
  onPauseRestart(): void
  onResume(): void
  onOpenPanel(): void
  onQuit(): void
}

/**
 * 托盘：左键单击（延迟约 250 ms 区分双击）切换悬停开关；双击弹主框；右键菜单。
 */
export class AppTray {
  private tray: Tray
  private clickTimer: NodeJS.Timeout | null = null
  private iconDir: string

  constructor(private a: TrayActions) {
    this.iconDir = app.isPackaged
      ? join(process.resourcesPath, 'tray')
      : join(app.getAppPath(), 'assets', 'tray')
    this.tray = new Tray(this.icon('paused'))
    this.tray.on('click', () => this.onClick())
    this.tray.on('double-click', () => this.onDoubleClick())
    this.tray.on('right-click', () => {
      this.tray.popUpContextMenu(this.buildMenu())
    })
    this.refresh()
  }

  private icon(state: 'normal' | 'paused'): Electron.NativeImage {
    try {
      const img = nativeImage.createFromPath(join(this.iconDir, `${state}.png`))
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16, quality: 'best' })
    } catch {
      // ignore
    }
    return nativeImage.createEmpty()
  }

  private onClick(): void {
    if (this.clickTimer) return
    this.clickTimer = setTimeout(() => {
      this.clickTimer = null
      this.a.onToggleHover()
    }, 250)
  }

  private onDoubleClick(): void {
    if (this.clickTimer) {
      clearTimeout(this.clickTimer)
      this.clickTimer = null
    }
    this.a.onOpenPanel()
  }

  private buildMenu(): Menu {
    const enabled = this.a.isHoverEnabled()
    const paused = this.a.isPaused()
    return Menu.buildFromTemplate([
      {
        label: '开启悬停翻译',
        type: 'checkbox',
        checked: enabled && !paused,
        click: () => this.a.onToggleHover()
      },
      { type: 'separator' },
      { label: '暂停 30 分钟', enabled: !paused, click: () => this.a.onPause30() },
      { label: '暂停到重启', enabled: !paused, click: () => this.a.onPauseRestart() },
      { label: '恢复', enabled: paused, click: () => this.a.onResume() },
      { type: 'separator' },
      { label: '弹出翻译框', click: () => this.a.onOpenPanel() },
      { type: 'separator' },
      { label: '退出', click: () => this.a.onQuit() }
    ])
  }

  refresh(): void {
    const enabled = this.a.isHoverEnabled()
    const paused = this.a.isPaused()
    const state = enabled && !paused ? 'normal' : 'paused'
    this.tray.setImage(this.icon(state))
    const hoverText = !enabled ? '悬停翻译：关' : paused ? `悬停翻译：${this.a.pauseLabel()}` : '悬停翻译：开'
    this.tray.setToolTip(`指译应用 · ${hoverText}`)
  }

  destroy(): void {
    if (this.clickTimer) {
      clearTimeout(this.clickTimer)
      this.clickTimer = null
    }
    this.tray.destroy()
  }
}
