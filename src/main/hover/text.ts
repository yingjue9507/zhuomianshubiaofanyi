/**
 * 纯文本工具：规范化、英文占比判定。供悬停调度与单元测试使用。
 */

const EDGE_JUNK = /^[\s.,;:!?"'()\[\]{}<>|~`]+|[\s.,;:!?"'()\[\]{}<>|~`]+$/g
const CODE_CHARS = /[{}()\[\];=<>|&*+\\~^`]/g

/** 去首尾空白与首尾杂符号，合并连续空白。 */
export function normalizeText(raw: string): string {
  if (!raw) return ''
  return raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim().replace(EDGE_JUNK, '')
}

/** 悬停模式最多 300 字符，尽量在空白处截断。 */
export function clampForHover(text: string, max = 300): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sp = cut.lastIndexOf(' ')
  if (sp > max * 0.6) return cut.slice(0, sp).trim()
  return cut
}

/**
 * 英文占比 = 字母数 / (字母数 + 数字 + 其他非空白字符)。
 * 代码符号较多时额外判定为非英文。
 */
export function englishRatio(text: string): number {
  let letters = 0
  let digits = 0
  let other = 0
  let code = 0
  for (const ch of text) {
    if (/\s/.test(ch)) continue
    if (/[A-Za-z]/.test(ch)) letters++
    else if (/[0-9]/.test(ch)) digits++
    else other++
  }
  const m = text.match(CODE_CHARS)
  if (m) code = m.length
  const total = letters + digits + other
  if (total === 0) return 0
  if (code >= 2 && code / total >= 0.2) return 0
  // 无空白的按键组合（如 Ctrl+C）不算可翻译文本
  if (!/\s/.test(text) && /[+^]/.test(text)) return 0
  return letters / total
}

export function isEnglishLike(text: string, minRatio = 0.6): boolean {
  if (!text) return false
  // 至少要有一个英文字母
  if (!/[A-Za-z]/.test(text)) return false
  return englishRatio(text) >= minRatio
}

/** 单词或短语（≤ maxWords 个词）。 */
export function isShortPhrase(text: string, maxWords = 3): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0 || words.length > maxWords) return false
  return words.every((w) => /^[A-Za-z][A-Za-z'-]*[.,!?]?$/.test(w))
}
