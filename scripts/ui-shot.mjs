// 离屏渲染截图：用 Electron offscreen 窗口加载真实的 card / panel 页面并截图，不显示任何窗口。
// 用法：electron scripts/ui-shot.mjs --user-data-dir=... --no-sandbox --disable-gpu
import { app, BrowserWindow, ipcMain } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'tmp', 'shots')
mkdirSync(outDir, { recursive: true })
const preload = join(root, 'out', 'preload', 'index.js')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const sampleState = {
  status: {
    hoverEnabled: true,
    paused: false,
    pauseLabel: '',
    helperRunning: true,
    helperError: '',
    shortcutErrors: [],
    providerHealth: {
      youdao: { ok: true, cooldownLeftMs: 0 },
      mymemory: { ok: true, cooldownLeftMs: 0 },
      google: { ok: false, cooldownLeftMs: 0 },
      baidu: { ok: true, cooldownLeftMs: 0 }
    }
  },
  settings: {
    autoEnableOnLaunch: false,
    shortcuts: { toggleHover: 'Alt+D', selection: 'Alt+S', panel: 'Alt+X', screenshot: 'Alt+T' },
    hover: { delayMs: 400, minEnglishRatio: 0.6, dismissMs: 1500, pauseOnFullscreen: true, excludeApps: [], blockKey: 'Control' },
    translate: { provider: 'auto', offlineDict: true, cache: true, enableGoogle: false },
    panel: { bounds: null },
    onboardingDone: false
  },
  logs: [
    { t: Date.now() - 9000, kind: 'app', msg: '指译应用原型已启动（悬停翻译默认关闭）' },
    { t: Date.now() - 8000, kind: 'helper', msg: '取词助手已连接' },
    { t: Date.now() - 5000, kind: 'hover', msg: '悬停翻译已开启' },
    { t: Date.now() - 3000, kind: 'hover', msg: '命中（uia-name）：translation' },
    { t: Date.now() - 2900, kind: 'translate', msg: '[hover] 11 字符 → baidu，180 ms' }
  ],
  lastOriginal: 'translation',
  lastResult: null,
  lastError: ''
}

const sampleResult = {
  ok: true,
  result: {
    original: 'translation',
    text: '翻译；译文',
    provider: 'baidu',
    phonetic: null,
    meanings: ['n. 翻译; 译文; 转化; 转译', 'v. 翻译; 转化'],
    cached: false,
    elapsedMs: 186
  }
}

ipcMain.handle('panel:get-state', () => sampleState)
ipcMain.handle('panel:toggle-hover', () => {})
ipcMain.handle('panel:pause', () => {})
ipcMain.handle('panel:translate', () => sampleResult)
ipcMain.on('panel:close', () => {})

async function shotPanel() {
  const win = new BrowserWindow({
    width: 440,
    height: 680,
    useContentSize: true,
    show: false,
    webPreferences: { preload, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  await win.loadFile(join(root, 'out', 'renderer', 'panel', 'index.html'))
  await wait(400)
  win.webContents.send('panel:state', sampleState)
  await wait(300)
  win.webContents.send('panel:prefill', 'translation')
  win.webContents.send('panel:state', { ...sampleState, lastResult: sampleResult.result })
  await wait(300)
  const img = await win.webContents.capturePage()
  writeFileSync(join(outDir, 'panel.png'), img.toPNG())
  console.log('panel.png', img.getSize())
  win.destroy()
}

async function shotCard(name, payload, height = 190) {
  const win = new BrowserWindow({
    width: 340,
    height,
    useContentSize: true,
    show: false,
    frame: false,
    backgroundColor: '#dfe7f3',
    webPreferences: { preload, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  await win.loadFile(join(root, 'out', 'renderer', 'card', 'index.html'))
  await wait(400)
  win.webContents.send('card:update', payload)
  await wait(350)
  const img = await win.webContents.capturePage()
  writeFileSync(join(outDir, name), img.toPNG())
  console.log(name, img.getSize())
  win.destroy()
}

// 每次进程只加载一个离屏窗口（同一进程中第二个离屏窗口会加载失败）
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1] || 'panel'

const CARD_SHOTS = {
  word: [
    'card-word.png',
    {
      status: 'done',
      original: 'translation',
      result: {
        original: 'translation',
        text: '翻译；译文',
        provider: 'baidu',
        phonetic: 'trænsˈleɪʃn',
        meanings: ['n. 翻译；译文；转化；转译', 'v. 翻译；转化'],
        cached: false,
        elapsedMs: 186
      }
    },
    190
  ],
  sentence: [
    'card-sentence.png',
    {
      status: 'done',
      original: 'The quick brown fox jumps over the lazy dog',
      result: {
        original: 'The quick brown fox jumps over the lazy dog',
        text: '那只敏捷的棕色狐狸跳过了懒惰的狗',
        provider: 'mymemory',
        cached: false,
        elapsedMs: 390
      }
    },
    140
  ],
  loading: ['card-loading.png', { status: 'loading', original: 'translation', mode: 'hover' }, 80],
  error: ['card-error.png', { status: 'error', original: 'Hello world', message: '翻译服务暂不可用，请检查网络' }, 150]
}

app.whenReady().then(async () => {
  try {
    if (only === 'panel') {
      await shotPanel()
    } else if (CARD_SHOTS[only]) {
      const [name, payload, h] = CARD_SHOTS[only]
      await shotCard(name, payload, h)
    }
  } catch (e) {
    console.error('ui-shot failed:', e)
  }
  app.quit()
})
