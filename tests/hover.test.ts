import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HoverController } from '../src/main/hover'
import { DEFAULT_SETTINGS } from '../src/main/store/settings.defaults'
import type { HelperEvent } from '../src/main/helper'

function makeCtx() {
  const request = vi.fn()
  const showResult = vi.fn()
  const hideCard = vi.fn()
  const beginHover = vi.fn()
  const log = vi.fn()
  const state = {
    cardVisible: false,
    cardPinned: false,
    pointerOnCard: false
  }
  const hover = new HoverController({
    helper: { request } as never,
    settings: () => DEFAULT_SETTINGS,
    log,
    isCardVisible: () => state.cardVisible,
    isCardPinned: () => state.cardPinned,
    isPointerOnCard: () => state.pointerOnCard,
    beginHover,
    hideCard,
    showResult,
    onStateChange: vi.fn()
  })
  const ev = (e: Omit<HelperEvent, 'event'> & { event: string }) => hover.handleEvent(e as HelperEvent)
  return { hover, request, showResult, hideCard, beginHover, log, state, ev }
}

const flush = () => vi.advanceTimersByTimeAsync(0)

describe('HoverController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T00:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('默认关闭：未开启时不触发取词', async () => {
    const { hover, request, ev } = makeCtx()
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(request).not.toHaveBeenCalled()
    expect(hover.enabled).toBe(false)
  })

  it('开启后静止 400ms 触发 readText，先清旧卡片再展示结果', async () => {
    const { hover, request, showResult, beginHover, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'translation', source: 'uia-name' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(399)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(beginHover).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('readText', { x: 100, y: 100 }, 300)
    await flush()
    expect(showResult).toHaveBeenCalledWith('translation', { x: 100, y: 100 }, 'hover')
  })

  it('移动超过 8px 重置计时；8px 内不重置', async () => {
    const { hover, request, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(300)
    ev({ event: 'mousemove', x: 105, y: 100 })
    await vi.advanceTimersByTimeAsync(99)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledTimes(1)

    request.mockClear()
    ev({ event: 'mousemove', x: 200, y: 200 })
    await vi.advanceTimersByTimeAsync(300)
    ev({ event: 'mousemove', x: 220, y: 200 })
    await vi.advanceTimersByTimeAsync(399)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledWith('readText', { x: 220, y: 200 }, 300)
  })

  it('非英文文本不触发翻译', async () => {
    const { hover, request, showResult, log, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: '这是一个中文句子', source: 'uia-name' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(400)
    await flush()
    expect(showResult).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('hover', expect.stringContaining('跳过'))
  })

  it('按住 Ctrl 不触发；松开后恢复', async () => {
    const { hover, request, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    ev({ event: 'keydown', key: 'Control' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(request).not.toHaveBeenCalled()
    ev({ event: 'keyup', key: 'Control' })
    ev({ event: 'mousemove', x: 140, y: 100 })
    await vi.advanceTimersByTimeAsync(400)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('同一位置微动不重复翻译；移到新位置重新触发并先收起旧卡片', async () => {
    const { hover, request, showResult, beginHover, state, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(400)
    await flush()
    state.cardVisible = true
    expect(showResult).toHaveBeenCalledTimes(1)

    ev({ event: 'mousemove', x: 102, y: 101 })
    await vi.advanceTimersByTimeAsync(400)
    await flush()
    expect(showResult).toHaveBeenCalledTimes(1)

    ev({ event: 'mousemove', x: 300, y: 300 })
    await vi.advanceTimersByTimeAsync(399)
    expect(beginHover).toHaveBeenCalledTimes(1) // 还未到延迟，旧卡片仍在
    await vi.advanceTimersByTimeAsync(1)
    await flush()
    expect(beginHover).toHaveBeenCalledTimes(2)
    expect(showResult).toHaveBeenCalledTimes(2)
    expect(showResult).toHaveBeenLastCalledWith('hover', { x: 300, y: 300 }, 'hover')
  })

  it('取词期间移开：旧请求作废', async () => {
    const { hover, request, showResult, ev } = makeCtx()
    hover.setEnabled(true)
    let resolveFirst: (v: unknown) => void = () => {}
    request.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveFirst = res
        })
    )
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(400)
    expect(request).toHaveBeenCalledTimes(1)
    // 移动到新位置（>8px），旧请求作废
    ev({ event: 'mousemove', x: 300, y: 300 })
    resolveFirst({ text: 'old', source: 'uia-name' })
    await flush()
    expect(showResult).not.toHaveBeenCalled()
    // 新位置继续正常
    request.mockResolvedValueOnce({ text: 'new', source: 'uia-name' })
    await vi.advanceTimersByTimeAsync(400)
    await flush()
    expect(showResult).toHaveBeenCalledTimes(1)
    expect(showResult).toHaveBeenCalledWith('new', { x: 300, y: 300 }, 'hover')
  })

  it('Esc 关闭卡片', async () => {
    const { hover, hideCard, state, ev } = makeCtx()
    hover.setEnabled(true)
    state.cardVisible = true
    ev({ event: 'keydown', key: 'Escape' })
    expect(hideCard).toHaveBeenCalledWith(true)
  })

  it('离开卡片 1.5s 后隐藏；指针在卡片内不隐藏', async () => {
    const { hideCard, state, ev } = makeCtx()
    state.cardVisible = true
    ev({ event: 'mousemove', x: 10, y: 10 })
    await vi.advanceTimersByTimeAsync(1499)
    expect(hideCard).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(hideCard).toHaveBeenCalledWith(false)

    hideCard.mockClear()
    state.pointerOnCard = true
    ev({ event: 'mousemove', x: 11, y: 10 })
    await vi.advanceTimersByTimeAsync(3000)
    expect(hideCard).not.toHaveBeenCalled()
  })

  it('指针仍停在原文附近时，微动不会触发自动隐藏', async () => {
    const { hover, request, hideCard, state, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(400)
    await flush()
    state.cardVisible = true
    ev({ event: 'mousemove', x: 106, y: 100 })
    await vi.advanceTimersByTimeAsync(3000)
    expect(hideCard).not.toHaveBeenCalled()
  })

  it('固定卡片时不再触发悬停，也不自动隐藏', async () => {
    const { hover, request, hideCard, state, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    state.cardPinned = true
    state.cardVisible = true
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(2000)
    expect(request).not.toHaveBeenCalled()
    expect(hideCard).not.toHaveBeenCalled()
  })

  it('关闭悬停开关时收起未固定的卡片', async () => {
    const { hover, beginHover, state } = makeCtx()
    hover.setEnabled(true)
    state.cardVisible = true
    hover.setEnabled(false)
    expect(beginHover).toHaveBeenCalledTimes(1)
  })

  it('暂停期间不触发，恢复后触发', async () => {
    const { hover, request, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    hover.pause(30)
    expect(hover.isPaused()).toBe(true)
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(800)
    expect(request).not.toHaveBeenCalled()
    hover.resume()
    ev({ event: 'mousemove', x: 150, y: 100 })
    await vi.advanceTimersByTimeAsync(400)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('指针在卡片上时不触发取词', async () => {
    const { hover, request, state, ev } = makeCtx()
    hover.setEnabled(true)
    state.pointerOnCard = true
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(800)
    expect(request).not.toHaveBeenCalled()
  })

  it('打字（普通按键）取消候选', async () => {
    const { hover, request, ev } = makeCtx()
    hover.setEnabled(true)
    request.mockResolvedValue({ text: 'hover', source: 'uia-name' })
    ev({ event: 'mousemove', x: 100, y: 100 })
    await vi.advanceTimersByTimeAsync(300)
    ev({ event: 'keydown', key: 'other' })
    await vi.advanceTimersByTimeAsync(800)
    expect(request).not.toHaveBeenCalled()
  })
})
