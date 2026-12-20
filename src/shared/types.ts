export type Mode = 'hover' | 'selection' | 'panel' | 'screenshot'

export type ProviderName = 'local-dict' | 'youdao' | 'mymemory' | 'google' | 'baidu'

export interface TranslateResult {
  original: string
  text: string
  provider: ProviderName
  phonetic?: string
  pos?: string[]
  meanings?: string[]
  cached: boolean
  offline?: boolean
  elapsedMs?: number
}

export type CardStatus = 'loading' | 'done' | 'error' | 'offline'

export interface CardPayload {
  status: CardStatus
  original: string
  result?: TranslateResult
  message?: string
  pinned?: boolean
  mode?: Mode
}

export type CardAction = 'copy' | 'pin' | 'close' | 'more' | 'retry'

export interface ShortcutSettings {
  toggleHover: string
  selection: string
  panel: string
  screenshot: string
}

export interface HoverSettings {
  delayMs: number
  minEnglishRatio: number
  dismissMs: number
  pauseOnFullscreen: boolean
  excludeApps: string[]
  blockKey: string
}

export interface TranslateSettings {
  provider: 'auto' | ProviderName
  offlineDict: boolean
  cache: boolean
  enableGoogle: boolean
}

export interface Settings {
  autoEnableOnLaunch: boolean
  shortcuts: ShortcutSettings
  hover: HoverSettings
  translate: TranslateSettings
  panel: { bounds: { x: number; y: number; width: number; height: number } | null }
  onboardingDone: boolean
}

export interface AppStatus {
  hoverEnabled: boolean
  paused: boolean
  pauseLabel: string
  helperRunning: boolean
  helperError: string
  shortcutErrors: string[]
  providerHealth: Record<string, { ok: boolean; cooldownLeftMs: number }>
}

export interface LogEntry {
  t: number
  kind: string
  msg: string
}

export interface PanelState {
  status: AppStatus
  settings: Settings
  logs: LogEntry[]
  lastOriginal: string
  lastResult: TranslateResult | null
  lastError: string
}

export interface TranslateOutcome {
  ok: boolean
  result?: TranslateResult
  error?: string
}

export interface ZhiyiApi {
  onCardUpdate(cb: (p: CardPayload) => void): void
  onCardHide(cb: () => void): void
  cardAction(action: CardAction): void
  cardPointer(inside: boolean): void
  cardResize(w: number, h: number): void
  onPanelState(cb: (s: PanelState) => void): void
  onPanelPrefill(cb: (text: string) => void): void
  panelGetState(): Promise<PanelState>
  panelToggleHover(): Promise<void>
  panelPause(mode: '30' | 'restart' | 'resume'): Promise<void>
  panelTranslate(text: string): Promise<TranslateOutcome>
  panelClose(): void
}
