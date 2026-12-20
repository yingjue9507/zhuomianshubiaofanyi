import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Settings } from '../../shared/types'
import { DEFAULT_SETTINGS } from './settings.defaults'

export { DEFAULT_SETTINGS }

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function merge<T>(base: T, patch: unknown): T {
  if (!isObj(base) || !isObj(patch)) return (patch === undefined ? base : (patch as T))
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const key of Object.keys(base as Record<string, unknown>)) {
    if (key in patch) out[key] = merge((base as Record<string, unknown>)[key], patch[key])
  }
  return out as T
}

export class SettingsStore {
  readonly dir: string
  readonly file: string
  private data: Settings

  constructor() {
    this.dir = app.getPath('userData')
    this.file = join(this.dir, 'settings.json')
    this.data = this.load()
  }

  private load(): Settings {
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, 'utf8'))
        return merge(DEFAULT_SETTINGS, raw)
      }
    } catch {
      // 损坏时回到默认值
    }
    return merge(DEFAULT_SETTINGS, {})
  }

  get(): Settings {
    return this.data
  }

  set(patch: Partial<Settings>): Settings {
    this.data = merge(this.data, patch)
    this.save()
    return this.data
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = this.file + '.tmp'
      writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      renameSync(tmp, this.file)
    } catch {
      // 忽略写入失败（原型阶段）
    }
  }
}
