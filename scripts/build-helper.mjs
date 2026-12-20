// 编译 C# 取词助手（调用系统自带 csc.exe）
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const helperDir = join(root, 'native', 'helper')
const r = spawnSync('cmd.exe', ['/c', join(helperDir, 'build.cmd')], {
  stdio: 'inherit',
  cwd: helperDir
})
process.exit(r.status ?? 1)
