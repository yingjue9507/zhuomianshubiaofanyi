import { app, clipboard, globalShortcut, ipcMain } from 'electron'
import { HelperClient, type HelperEvent } from './helper'
import { SettingsStore } from './store/settings'
import { Translator } from './translator'
import { HoverController } from './hover'
import { normalizeText } from './hover/text'
import { AppTray } from './tray'
import { CardWindow } from './windows/card'
import { PanelWindow } from './windows/panel'
import type {
  AppStatus,
  LogEntry,
  Mode,
  PanelState,
  TranslateOutcome,
  TranslateResult
} from '../shared/types'

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

let settings: SettingsStore
let helper: HelperClient
let translator: Translator
let hover: HoverController
let card!: CardWindow
let panel!: PanelWindow
let tray!: AppTray

let cardSeq = 0
let cardAbort: AbortController | null = null
let lastOriginal = ''
let lastResult: TranslateResult | null = null
let lastError = ''
let lastHelperRunning: boolean | null = null
let isQuitting = false
const logs: LogEntry[] = []
const shortcutErrors: string[] = []

function log(kind: string, msg: string): void {
  logs.push({ t: Date.now(), kind, msg })
  if (logs.length > 40) logs.shift()
  console.log(`[${kind}] ${msg}`)
  refreshUi()
}

function status(): AppStatus {
  return {
    hoverEnabled: hover.enabled,
    paused: hover.isPaused(),
    pauseLabel: hover.pauseLabel(),
    helperRunning: helper.running,
    helperError: helper.lastError,
    shortcutErrors: [...shortcutErrors],
    providerHealth: translator.healthSnapshot()
  }
}

function panelState(): PanelState {
  return {
    status: status(),
    settings: settings.get(),
    logs: logs.slice(-30),
    lastOriginal,
    lastResult,
    lastError
  }
}

function refreshUi(): void {
  tray?.refresh()
  panel?.push()
}

// ---------- 卡片翻译流程 ----------

/** 取消当前卡片翻译（中止网络请求），并让旧结果作废。 */
function cancelCardWork(): void {
  cardSeq++
  if (cardAbort) {
    cardAbort.abort()
    cardAbort = null
  }
}

async function runCardTranslate(
  text: string,
  pos: { x: number; y: number },
  mode: Mode
): Promise<void> {
  cancelCardWork()
  const my = cardSeq
  const ctrl = new AbortController()
  cardAbort = ctrl
  lastOriginal = text
  lastError = ''
  lastResult = null
  card.showAt({ status: 'loading', original: text, mode }, pos)
  refreshUi()
  // 保护计时：任何情况下“翻译中”都不会一直停留
  const guard = setTimeout(() => ctrl.abort(), mode === 'hover' ? 3500 : 15000)
  try {
    const res = await translator.translate(text, mode, ctrl.signal)
    clearTimeout(guard)
    if (my !== cardSeq) return
    lastResult = res
    lastError = ''
    card.showAt({ status: 'done', original: text, result: res, mode }, pos)
    log(
      'translate',
      `[${mode}] ${text.length} 字符 → ${res.provider}，${res.elapsedMs ?? '?'} ms${res.cached ? '（缓存）' : ''}`
    )
  } catch (e) {
    clearTimeout(guard)
    if (my !== cardSeq) return
    const msg = (e as Error).message || '翻译失败'
    lastError = msg
    if (mode === 'hover') {
      // 悬停场景失败静默
      card.hide(true)
    } else {
      card.showAt({ status: 'error', original: text, message: msg, mode }, pos)
    }
    log('translate', `[${mode}] 失败：${msg}`)
    refreshUi()
  } finally {
    if (cardAbort === ctrl) cardAbort = null
  }
}

function onCardAction(action: string): void {
  const p = card.current()
  if (action === 'copy') {
    const text = p?.result?.text || p?.original || ''
    if (text) {
      clipboard.writeText(text)
      log('card', '已复制译文')
    }
  } else if (action === 'pin') {
    card.setPinned(!card.pinned)
    if (card.pinned) {
      hover.clearHideTimer()
      log('card', '卡片已固定')
    } else {
      hover.notifyCardPointer(card.pointerInside)
      log('card', '已取消固定')
    }
  } else if (action === 'close') {
    cancelCardWork()
    card.hide(true)
  } else if (action === 'more') {
    const text = p?.original || ''
    cancelCardWork()
    card.hide(true)
    panel.show(text)
  } else if (action === 'retry') {
    if (p?.original) void runCardTranslate(p.original, card.cursorPhysical(), p.mode || 'hover')
  }
}

// ---------- 悬停开关、暂停 ----------

function toggleHover(): void {
  hover.toggle()
}

async function translateSelection(): Promise<void> {
  const pos = { ...hover.pointer }
  try {
    const r = await helper.request<{ text: string; source: string }>('getSelection', {}, 2500)
    const text = normalizeText(r?.text || '').slice(0, 2000)
    if (!text) {
      log('selection', '未取到选中的文字')
      return
    }
    log('selection', `取到选区文字（${r.source}，${text.length} 字符）`)
    hover.resetTrigger()
    void runCardTranslate(text, pos, 'selection')
  } catch (e) {
    log('selection', '读取选区失败：' + (e as Error).message)
  }
}

// ---------- 快捷键 ----------

function registerShortcuts(): void {
  shortcutErrors.length = 0
  const s = settings.get().shortcuts
  const items: Array<[string, string, () => void]> = [
    ['悬停开关', s.toggleHover, toggleHover],
    ['划词翻译', s.selection, () => void translateSelection()],
    ['主翻译框', s.panel, () => togglePanel()]
  ]
  for (const [label, accel, fn] of items) {
    if (!accel) continue
    try {
      const ok = globalShortcut.register(accel, fn)
      if (!ok) {
        shortcutErrors.push(`${label}快捷键 ${accel} 注册失败（可能被占用）`)
        log('shortcut', `${label}快捷键 ${accel} 注册失败`)
      }
    } catch (e) {
      shortcutErrors.push(`${label}快捷键 ${accel} 无效：${(e as Error).message}`)
    }
  }
}

function togglePanel(): void {
  if (panel.isVisible()) panel.hide()
  else panel.show()
}

// ---------- 启动 ----------

function setupIpc(): void {
  ipcMain.on('card:action', (_e, action: string) => onCardAction(action))
  ipcMain.on('card:pointer', (_e, inside: boolean) => {
    card.pointerInside = !!inside
    hover.notifyCardPointer(!!inside)
  })
  ipcMain.on('card:size', (_e, size: { w: number; h: number }) => {
    if (size && typeof size.w === 'number' && typeof size.h === 'number') {
      card.setSize(size.w, size.h)
    }
  })
  ipcMain.handle('panel:get-state', () => panelState())
  ipcMain.handle('panel:toggle-hover', () => {
    toggleHover()
  })
  ipcMain.handle('panel:pause', (_e, mode: string) => {
    if (mode === '30') hover.pause(30)
    else if (mode === 'restart') hover.pause('restart')
    else hover.resume()
  })
  ipcMain.handle('panel:translate', async (_e, raw: string): Promise<TranslateOutcome> => {
    const text = normalizeText(String(raw || '')).slice(0, 2000)
    if (!text) return { ok: false, error: '请输入要翻译的英文' }
    lastOriginal = text
    lastError = ''
    try {
      const res = await translator.translate(text, 'panel')
      lastResult = res
      lastError = ''
      refreshUi()
      return { ok: true, result: res }
    } catch (e) {
      lastError = (e as Error).message || '翻译失败'
      lastResult = null
      refreshUi()
      return { ok: false, error: lastError }
    }
  })
  ipcMain.on('panel:close', () => panel.hide())
}

function onHelperEvent(ev: HelperEvent): void {
  hover.handleEvent(ev)
}

function onHelperStatus(): void {
  if (lastHelperRunning !== helper.running) {
    lastHelperRunning = helper.running
    if (helper.running) log('helper', '取词助手已连接')
    else log('helper', '取词助手未运行' + (helper.lastError ? '：' + helper.lastError : ''))
  }
  refreshUi()
}

function bootstrap(): void {
  app.setAppUserModelId('com.zhiyi.app')

  settings = new SettingsStore()
  helper = new HelperClient()
  translator = new Translator(
    () => settings.get(),
    (kind, msg) => log(kind, msg)
  )

  hover = new HoverController({
    helper,
    settings: () => settings.get(),
    log: (kind, msg) => log(kind, msg),
    isCardVisible: () => card.visible,
    isCardPinned: () => card.pinned,
    isPointerOnCard: (x, y) => card.containsPhysical(x, y),
    beginHover: () => {
      if (card.pinned) return
      if (card.visible) cancelCardWork()
      card.hide(false)
    },
    hideCard: (force) => {
      if (card.pinned && !force) return
      if (card.visible) cancelCardWork()
      card.hide(force)
    },
    showResult: (text, pos, mode) => {
      void runCardTranslate(text, pos, mode)
    },
    onStateChange: () => refreshUi()
  })

  card = new CardWindow({
    onAction: onCardAction,
    onPointer: (inside) => hover.notifyCardPointer(inside),
    onHidden: () => hover.onCardHidden()
  })

  panel = new PanelWindow(() => panelState())

  tray = new AppTray({
    isHoverEnabled: () => hover.enabled,
    isPaused: () => hover.isPaused(),
    pauseLabel: () => hover.pauseLabel(),
    onToggleHover: () => toggleHover(),
    onPause30: () => hover.pause(30),
    onPauseRestart: () => hover.pause('restart'),
    onResume: () => hover.resume(),
    onOpenPanel: () => panel.show(),
    onQuit: () => quitApp()
  })

  helper.on('event', onHelperEvent)
  helper.on('status', onHelperStatus)
  setupIpc()
  registerShortcuts()

  // 默认关闭悬停；只有用户明确配置 autoEnableOnLaunch 时才自动开启
  if (settings.get().autoEnableOnLaunch) hover.setEnabled(true)

  helper.start()
  log('app', '指译应用原型已启动（悬停翻译默认关闭）')
}

function quitApp(): void {
  isQuitting = true
  try {
    globalShortcut.unregisterAll()
    helper?.stop()
    tray?.destroy()
  } catch {
    // ignore
  }
  app.quit()
}

if (gotLock) {
  app.on('second-instance', () => {
    panel?.show()
  })

  app.on('before-quit', () => {
    isQuitting = true
    panel?.allowClose()
    card?.win.destroy()
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    helper?.stop()
  })

  // 托盘常驻：窗口全部隐藏/关闭时不退出
  app.on('window-all-closed', () => {
    if (isQuitting) app.quit()
  })

  process.on('uncaughtException', (err) => {
    try {
      log('error', 'uncaughtException: ' + err.message)
    } catch {
      // ignore
    }
  })

  void app.whenReady().then(bootstrap)
}
