// assets/icon.svg → icon.png / icon.ico（多尺寸）/ 托盘状态图标
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import pngToIco from 'png-to-ico'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const assets = join(root, 'assets')
const svg = await readFile(join(assets, 'icon.svg'), 'utf8')

const render = (source, size) =>
  sharp(Buffer.from(source), { density: 384 }).resize(size, size).png().toBuffer()

// 应用图标
const icoSizes = [16, 24, 32, 48, 64, 128, 256]
const icoPngs = await Promise.all(icoSizes.map((s) => render(svg, s)))
const ico = await pngToIco(icoPngs)
await writeFile(join(assets, 'icon.ico'), ico)
await writeFile(join(assets, 'icon.png'), await render(svg, 512))

// 托盘状态图标：只替换渐变起止色
const states = {
  normal: ['#2563EB', '#06B6D4'],
  paused: ['#94A3B8', '#64748B'],
  working: ['#10B981', '#0EA5E9'],
  offline: ['#F59E0B', '#EF4444']
}
const trayDir = join(assets, 'tray')
await mkdir(trayDir, { recursive: true })
for (const [name, [a, b]] of Object.entries(states)) {
  const variant = svg
    .replace('stop-color="#2563EB"', `stop-color="${a}"`)
    .replace('stop-color="#06B6D4"', `stop-color="${b}"`)
  await writeFile(join(trayDir, `${name}.png`), await render(variant, 32))
}

console.log('[build-icons] OK: icon.ico, icon.png, tray/{normal,paused,working,offline}.png')
