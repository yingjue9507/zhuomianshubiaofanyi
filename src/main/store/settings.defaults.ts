import type { Settings } from '../../shared/types'

/** 默认设置（与 技术方案.md 5.4 一致）。悬停翻译启动后默认关闭。 */
export const DEFAULT_SETTINGS: Settings = {
  autoEnableOnLaunch: false,
  shortcuts: {
    toggleHover: 'Alt+D',
    selection: 'Alt+S',
    panel: 'Alt+X',
    screenshot: 'Alt+T'
  },
  hover: {
    delayMs: 400,
    minEnglishRatio: 0.6,
    dismissMs: 1500,
    pauseOnFullscreen: true,
    excludeApps: [],
    blockKey: 'Control'
  },
  translate: {
    provider: 'auto',
    offlineDict: true,
    cache: true,
    enableGoogle: false
  },
  panel: { bounds: null },
  onboardingDone: false
}
