import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

export interface HelperEvent {
  event: string
  [k: string]: unknown
}

interface Pending {
  resolve: (v: unknown) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

/**
 * 取词助手进程管理：启动、stdio JSON 行协议、请求超时、崩溃重启（1 分钟内最多 3 次）。
 */
export class HelperClient extends EventEmitter {
  running = false
  lastError = ''
  readyInfo: Record<string, unknown> | null = null

  private proc: ChildProcess | null = null
  private buf = ''
  private nextId = 1
  private pending = new Map<number, Pending>()
  private restartTimes: number[] = []
  private stopping = false
  private restartTimer: NodeJS.Timeout | null = null

  exePath(): string {
    return app.isPackaged
      ? join(process.resourcesPath, 'helper', 'zhiyi-helper.exe')
      : join(app.getAppPath(), 'native', 'helper', 'bin', 'zhiyi-helper.exe')
  }

  start(): void {
    this.stopping = false
    if (this.proc) return
    const exe = this.exePath()
    if (!existsSync(exe)) {
      this.lastError = '取词助手不存在：' + exe
      this.emit('status')
      return
    }
    let proc: ChildProcess
    try {
      proc = spawn(exe, ['--parent', String(process.pid)], {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true
      })
    } catch (e) {
      this.lastError = '取词助手启动失败：' + (e as Error).message
      this.emit('status')
      this.scheduleRestart()
      return
    }
    this.proc = proc
    this.buf = ''
    this.lastError = ''
    proc.stdout?.setEncoding('utf8')
    proc.stdout?.on('data', (chunk: string) => this.onData(chunk))
    proc.on('error', (err) => {
      this.lastError = '取词助手错误：' + err.message
    })
    proc.on('exit', (code) => {
      for (const [, p] of this.pending) {
        clearTimeout(p.timer)
        p.reject(new Error('helper exited'))
      }
      this.pending.clear()
      if (this.proc === proc) {
        this.proc = null
        this.running = false
      }
      this.emit('status')
      if (!this.stopping) this.scheduleRestart()
    })
  }

  private scheduleRestart(): void {
    if (this.stopping || this.restartTimer) return
    const now = Date.now()
    this.restartTimes = this.restartTimes.filter((t) => now - t < 60_000)
    if (this.restartTimes.length >= 3) {
      this.lastError = '取词助手多次异常退出，已停止重启'
      this.emit('status')
      return
    }
    this.restartTimes.push(now)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      this.start()
    }, 500)
  }

  private onData(chunk: string): void {
    this.buf += chunk
    let idx: number
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx).trim()
      this.buf = this.buf.slice(idx + 1)
      if (!line) continue
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (typeof msg.id === 'number') {
        const p = this.pending.get(msg.id)
        if (!p) continue
        this.pending.delete(msg.id)
        clearTimeout(p.timer)
        if (msg.ok) p.resolve(msg.data)
        else p.reject(new Error(String(msg.error || 'helper error')))
      } else if (typeof msg.event === 'string') {
        if (msg.event === 'ready') {
          this.running = true
          this.readyInfo = msg
          this.emit('status')
        }
        this.emit('event', msg as HelperEvent)
      }
    }
  }

  request<T = unknown>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 300): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const proc = this.proc
      if (!proc || !proc.stdin || proc.killed) {
        reject(new Error('helper not running'))
        return
      }
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('timeout'))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        timer
      })
      try {
        proc.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n')
      } catch (e) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error('write failed: ' + (e as Error).message))
      }
    })
  }

  stop(): void {
    this.stopping = true
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }
    const proc = this.proc
    this.proc = null
    this.running = false
    if (proc) {
      try {
        proc.stdin?.write(JSON.stringify({ id: 0, cmd: 'exit' }) + '\n')
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          proc.kill()
        } catch {
          // ignore
        }
      }, 300)
    }
  }
}
