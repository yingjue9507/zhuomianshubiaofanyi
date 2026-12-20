// T5 在线通道实测脚本：对 有道 / MyMemory / 百度 sug / Google 发送样本，统计可用率、P50/P95 耗时。
// 用法：node scripts/bench-providers.mjs [每类样本数]
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const perClass = Number(process.argv[2] || 10)
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const WORDS = ['translation', 'hover', 'available', 'require', 'prototype', 'dictionary', 'support', 'network', 'window', 'shortcut', 'pause', 'resume', 'selection', 'screenshot', 'clipboard', 'offline', 'provider', 'cache', 'latency', 'install']
const PHRASES = ['give up', 'look forward to', 'take care of', 'in charge of', 'run out of', 'pay attention to', 'on purpose', 'by accident', 'as soon as possible', 'make up your mind', 'turn off the light', 'pick up the phone', 'a piece of cake', 'break the ice', 'keep in touch', 'at the same time', 'for example', 'in addition', 'as a result', 'in other words']
const SENTENCES = [
  'The quick brown fox jumps over the lazy dog.',
  'Please turn off the lights before you leave the room.',
  'I would like to book a table for two at seven tonight.',
  'This application translates English words under the mouse pointer.',
  'The meeting has been postponed until next Monday morning.',
  'She has been learning Chinese for three years.',
  'Could you please send me the report by Friday?',
  'The weather is getting colder, so remember to wear a warm coat.',
  'We need to find a better way to solve this problem.',
  'He was so tired that he fell asleep on the sofa.',
  'The new version will be released at the end of this month.',
  'Please read the instructions carefully before using this product.',
  'Many people prefer to work from home these days.',
  'The price of the product includes shipping and handling.',
  'I cannot open the file because it is corrupted.',
  'You should save your work frequently to avoid losing data.',
  'The restaurant is famous for its delicious seafood.',
  'They decided to travel to Japan during the summer holiday.',
  'It is important to check the spelling of every word.',
  'The company plans to open ten new stores next year.'
]
const N = 200
const words = Array.from({ length: perClass }, (_, i) => WORDS[i % WORDS.length])
const phrases = Array.from({ length: perClass }, (_, i) => PHRASES[i % PHRASES.length])
const sentences = Array.from({ length: Math.max(perClass * 2, 20) }, (_, i) => SENTENCES[i % SENTENCES.length])

async function timed(fn, timeoutMs = 5000) {
  const t0 = performance.now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const out = await fn(ctrl.signal)
    clearTimeout(timer)
    return { ok: true, ms: Math.round(performance.now() - t0), out }
  } catch (e) {
    clearTimeout(timer)
    return { ok: false, ms: Math.round(performance.now() - t0), err: ctrl.signal.aborted ? 'timeout' : String(e.message || e) }
  }
}

async function youdao(text, signal) {
  const res = await fetch('https://aidemo.youdao.com/trans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: new URLSearchParams({ q: text, from: 'en', to: 'zh-CHS' }).toString(),
    signal
  })
  const d = await res.json()
  if (String(d.errorCode) !== '0') throw new Error('code ' + (d.code ?? d.errorCode) + ' ' + (d.msg || ''))
  return (d.translation || []).join(' ')
}

async function mymemory(text, signal) {
  const res = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=' + encodeURIComponent('en|zh-CN'), { headers: { 'User-Agent': UA }, signal })
  const d = await res.json()
  if (String(d.responseStatus) !== '200') throw new Error('status ' + d.responseStatus)
  const t = d.responseData?.translatedText || ''
  if (!t || /MYMEMORY WARNING/i.test(t)) throw new Error('empty')
  return t
}

async function baidu(text, signal) {
  const res = await fetch('https://fanyi.baidu.com/sug', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA, Referer: 'https://fanyi.baidu.com/' },
    body: new URLSearchParams({ kw: text }).toString(),
    signal
  })
  const d = await res.json()
  if (Number(d.errno) !== 0 || !Array.isArray(d.data) || !d.data.length) throw new Error('errno ' + d.errno)
  return d.data[0].v
}

async function google(text, signal) {
  const res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=' + encodeURIComponent(text), { headers: { 'User-Agent': UA }, signal })
  const t = await res.text()
  const d = JSON.parse(t)
  const parts = (d[0] || []).map((s) => s[0]).filter(Boolean)
  if (!parts.length) throw new Error('empty')
  return parts.join('')
}

const channels = {
  youdao: { fn: youdao, classes: { word: words, phrase: phrases, sentence: sentences } },
  mymemory: { fn: mymemory, classes: { word: words, phrase: phrases, sentence: sentences } },
  baidu: { fn: baidu, classes: { word: words, phrase: phrases } },
  google: { fn: google, classes: { word: words, phrase: phrases, sentence: sentences } }
}

const pct = (arr, p) => {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}

const report = {}
const samples = { word: [], phrase: [], sentence: [] }
for (const [name, ch] of Object.entries(channels)) {
  report[name] = {}
  for (const [cls, list] of Object.entries(ch.classes)) {
    const results = []
    for (const text of list) {
      const r = await timed((signal) => ch.fn(text, signal))
      results.push({ text, ...r })
      if (name === 'mymemory') samples[cls].push({ text, ok: r.ok, out: r.out || r.err, ms: r.ms })
      await new Promise((r) => setTimeout(r, 120))
    }
    const okList = results.filter((r) => r.ok)
    report[name][cls] = {
      total: results.length,
      ok: okList.length,
      rate: Math.round((okList.length / results.length) * 100) + '%',
      p50: pct(okList.map((r) => r.ms), 50),
      p95: pct(okList.map((r) => r.ms), 95),
      errors: [...new Set(results.filter((r) => !r.ok).map((r) => r.err))]
    }
  }
  console.log(name, JSON.stringify(report[name]))
}

mkdirSync(join(root, 'tmp'), { recursive: true })
writeFileSync(join(root, 'tmp', 'bench-providers.json'), JSON.stringify(report, null, 2))
writeFileSync(join(root, 'tmp', 'bench-mymemory-samples.json'), JSON.stringify(samples, null, 2))
console.log('saved tmp/bench-providers.json')
