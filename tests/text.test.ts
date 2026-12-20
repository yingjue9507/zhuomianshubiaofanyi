import { describe, expect, it } from 'vitest'
import { clampForHover, englishRatio, isEnglishLike, isShortPhrase, normalizeText } from '../src/main/hover/text'

describe('normalizeText', () => {
  it('去除首尾空白与杂符号，合并空白', () => {
    expect(normalizeText('  (Hello   world!)  ')).toBe('Hello world')
    expect(normalizeText('"translation."')).toBe('translation')
    expect(normalizeText('')).toBe('')
  })
})

describe('englishRatio / isEnglishLike', () => {
  it('纯英文与中英混合', () => {
    expect(englishRatio('translation')).toBe(1)
    expect(isEnglishLike('translation', 0.6)).toBe(true)
    expect(isEnglishLike('这是一个中文句子', 0.6)).toBe(false)
    expect(isEnglishLike('2024', 0.6)).toBe(false)
    expect(isEnglishLike('Ctrl+C', 0.6)).toBe(false)
  })
  it('代码行跳过', () => {
    expect(isEnglishLike('if (x > 0) { return foo(x); }', 0.6)).toBe(false)
    expect(isEnglishLike('const a = b + c;', 0.6)).toBe(false)
  })
  it('正常句子通过', () => {
    expect(isEnglishLike('Hello world, this is a test.', 0.6)).toBe(true)
  })
})

describe('clampForHover', () => {
  it('超过 300 字符时截断', () => {
    const long = 'word '.repeat(100).trim()
    const out = clampForHover(long, 300)
    expect(out.length).toBeLessThanOrEqual(300)
    expect(out.endsWith(' ')).toBe(false)
  })
})

describe('isShortPhrase', () => {
  it('单词与短语', () => {
    expect(isShortPhrase('hello')).toBe(true)
    expect(isShortPhrase('give up')).toBe(true)
    expect(isShortPhrase('look forward to')).toBe(true)
    expect(isShortPhrase('this is a full sentence with many words')).toBe(false)
    expect(isShortPhrase('2024')).toBe(false)
  })
})
