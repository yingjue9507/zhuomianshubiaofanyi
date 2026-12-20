// 开发调试小工具：通过 Chrome DevTools Protocol 操作本应用的渲染页面（仅在启动时带 --remote-debugging-port 可用）
// 用法：
//   node scripts/cdp.mjs list
//   node scripts/cdp.mjs eval <urlPart> "<js expression>"
//   node scripts/cdp.mjs shot <urlPart> <out.png>
//   node scripts/cdp.mjs navigate <urlPart> <url>
import { writeFileSync } from 'node:fs'

const port = process.env.CDP_PORT || '9222'
const base = `http://127.0.0.1:${port}`

async function targets() {
  const r = await fetch(base + '/json')
  return await r.json()
}

async function connect(urlPart) {
  const list = await targets()
  const t = list.find((x) => x.type === 'page' && x.url.includes(urlPart))
  if (!t) {
    console.error('target not found:', urlPart, 'have:', list.map((x) => x.type + ':' + x.url).join(', '))
    process.exit(1)
  }
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = rej
  })
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m)
      pending.delete(m.id)
    }
  }
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = ++id
      pending.set(n, res)
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  return { ws, send, target: t }
}

const [cmd, a, b] = process.argv.slice(2)
if (cmd === 'list') {
  for (const t of await targets()) console.log(t.type, t.title, '|', t.url)
} else if (cmd === 'eval') {
  const c = await connect(a)
  const r = await c.send('Runtime.evaluate', { expression: b, awaitPromise: true, returnByValue: true })
  console.log(JSON.stringify(r.result ?? r, null, 2))
  c.ws.close()
} else if (cmd === 'shot') {
  const c = await connect(a)
  const r = await c.send('Page.captureScreenshot', { format: 'png' })
  if (!r.result || !r.result.data) {
    console.error('shot failed', JSON.stringify(r))
    process.exit(1)
  }
  writeFileSync(b, Buffer.from(r.result.data, 'base64'))
  console.log('saved', b)
  c.ws.close()
} else if (cmd === 'navigate') {
  const c = await connect(a)
  const r = await c.send('Page.navigate', { url: b })
  console.log(JSON.stringify(r.result ?? r))
  c.ws.close()
} else {
  console.log('usage: list | eval <urlPart> <js> | shot <urlPart> <out.png> | navigate <urlPart> <url>')
}
process.exit(0)
