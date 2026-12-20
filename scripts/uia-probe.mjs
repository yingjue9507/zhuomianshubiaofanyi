// UIA 取词探针：打开一个临时测试窗口，调用取词助手 readText 检查读取结果。
// 用法：npx electron scripts/uia-probe.mjs --user-data-dir=... --no-sandbox --disable-gpu
import { app, BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const exe = join(root, 'native', 'helper', 'bin', 'zhiyi-helper.exe')

const HTML = `<!doctype html><html><body style="margin:20px;font:18px Arial;color:#111;background:#fff">
<p id="para" style="width:560px;line-height:28px;margin:0 0 20px">The quick brown fox jumps over the lazy dog and keeps running through the forest until sunset.</p>
<p style="font-size:14px;margin:0 0 12px">Short label: <a id="link" href="#">documentation</a></p>
<input id="inp" style="width:520px;font:18px Arial;padding:4px" value="Hello wonderful world of translation">
<textarea id="ta" style="width:520px;height:90px;font:18px Arial;padding:4px;margin-top:12px">First line of text in a box.
Second line here for testing purposes.</textarea>
</body></html>`

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function startHelper() {
  const p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  let buf = ''
  const pending = new Map()
  p.stdout.setEncoding('utf8')
  p.stdout.on('data', (d) => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line) continue
      let m
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (typeof m.id === 'number' && pending.has(m.id)) {
        pending.get(m.id)(m)
        pending.delete(m.id)
      }
    }
  })
  let id = 1
  const req = (cmd, args) =>
    new Promise((res) => {
      const my = id++
      pending.set(my, res)
      p.stdin.write(JSON.stringify({ id: my, cmd, ...args }) + '\n')
      setTimeout(() => res({ ok: false, error: 'timeout' }), 1500)
    })
  return { p, req }
}

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      x: 80,
      y: 80,
      width: 660,
      height: 380,
      frame: false,
      show: false,
      alwaysOnTop: true,
      focusable: false,
      webPreferences: { sandbox: true, contextIsolation: true }
    })
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML))
    win.showInactive()
    await wait(700)
    const b = win.getBounds()
    const points = await win.webContents.executeJavaScript(`(() => {
      const out = {}
      const para = document.getElementById('para')
      function wordAt(el, word, textNode) {
        const tn = textNode || el.firstChild
        const idx = el.textContent.indexOf(word)
        const r = document.createRange()
        r.setStart(tn, idx)
        r.setEnd(tn, idx + word.length)
        const rect = r.getBoundingClientRect()
        return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
      }
      out.quick = wordAt(para, 'quick')
      out.brown = wordAt(para, 'brown')
      out.jumps = wordAt(para, 'jumps')
      out.over = wordAt(para, 'over')
      out.lazy = wordAt(para, 'lazy')
      out.dog = wordAt(para, 'dog')
      out.running = wordAt(para, 'running')
      out.forest = wordAt(para, 'forest')
      out.sunset = wordAt(para, 'sunset')
      out.doc = wordAt(document.getElementById('link'), 'documentation')
      const inp = document.getElementById('inp'), ta = document.getElementById('ta')
      const ir = inp.getBoundingClientRect(), tr = ta.getBoundingClientRect()
      out.inputHello = { x: Math.round(ir.left + 22), y: Math.round(ir.top + ir.height / 2) }
      out.inputWorld = { x: Math.round(ir.left + 172), y: Math.round(ir.top + ir.height / 2) }
      out.taFirst = { x: Math.round(tr.left + 18), y: Math.round(tr.top + 18) }
      out.taSecond = { x: Math.round(tr.left + 22), y: Math.round(tr.top + 40) }
      return out
    })()`)
    const helper = startHelper()
    await wait(300)
    for (const [name, p] of Object.entries(points)) {
      const r = await helper.req('readText', { x: b.x + p.x, y: b.y + p.y })
      console.log(name.padEnd(12), `(${b.x + p.x},${b.y + p.y})`, '=>', JSON.stringify(r).slice(0, 300))
    }
    try {
      helper.p.stdin.write(JSON.stringify({ id: 0, cmd: 'exit' }) + '\n')
    } catch {}
    win.destroy()
  } catch (e) {
    console.error('probe failed:', e)
  }
  app.quit()
})
