import type { BrowserWindow } from 'electron'
import { join } from 'node:path'

/** 渲染页面加载：开发用 vite dev server，打包后用 out/renderer 下的静态文件。 */
export function loadPage(win: BrowserWindow, page: 'card' | 'panel'): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void win.loadURL(`${devUrl}/${page}/index.html`)
  } else {
    void win.loadFile(join(__dirname, `../renderer/${page}/index.html`))
  }
}

export function preloadPath(): string {
  return join(__dirname, '../preload/index.js')
}
