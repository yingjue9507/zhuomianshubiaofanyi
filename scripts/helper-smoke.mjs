// 取词助手冒烟测试：启动 exe，发送 ping / readText / capture，打印响应。
// 用法：node scripts/helper-smoke.mjs [x] [y]
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const exe = join(root, 'native', 'helper', 'bin', 'zhiyi-helper.exe')
if (!existsSync(exe)) {
  console.error('未找到助手：', exe, '（先运行 npm run build:helper）')
  process.exit(1)
}
const x = Number(process.argv[2] || 500)
const y = Number(process.argv[3] || 300)
const outPng = join(os.tmpdir(), 'zhiyi', `smoke-${Date.now()}.png`)

const p = spawn(exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
const got = []
let buf = ''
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
    if (m.id) {
      got.push(m)
      console.log('RESP', JSON.stringify(m).slice(0, 400))
    } else if (m.event === 'ready') {
      console.log('READY', JSON.stringify(m))
    }
  }
})

const send = (o) => p.stdin.write(JSON.stringify(o) + '\n')
send({ id: 1, cmd: 'ping' })
send({ id: 2, cmd: 'readText', x, y })
send({ id: 3, cmd: 'capture', x: Math.max(0, x - 180), y: Math.max(0, y - 80), w: 360, h: 160, path: outPng })
setTimeout(() => {
  console.log('DONE', got.length, 'responses')
  p.kill()
  process.exit(got.length >= 3 ? 0 : 1)
}, 1500)
