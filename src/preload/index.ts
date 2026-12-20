import { contextBridge, ipcRenderer } from 'electron'
import type {
  CardAction,
  CardPayload,
  PanelState,
  TranslateOutcome,
  ZhiyiApi
} from '../shared/types'

const api: ZhiyiApi = {
  onCardUpdate(cb) {
    ipcRenderer.on('card:update', (_e, p: CardPayload) => cb(p))
  },
  onCardHide(cb) {
    ipcRenderer.on('card:hide', () => cb())
  },
  cardAction(action: CardAction) {
    ipcRenderer.send('card:action', action)
  },
  cardPointer(inside: boolean) {
    ipcRenderer.send('card:pointer', inside)
  },
  cardResize(w: number, h: number) {
    ipcRenderer.send('card:size', { w, h })
  },
  onPanelState(cb) {
    ipcRenderer.on('panel:state', (_e, s: PanelState) => cb(s))
  },
  onPanelPrefill(cb: (text: string) => void) {
    ipcRenderer.on('panel:prefill', (_e, text: string) => cb(text))
  },
  panelGetState() {
    return ipcRenderer.invoke('panel:get-state') as Promise<PanelState>
  },
  panelToggleHover() {
    return ipcRenderer.invoke('panel:toggle-hover') as Promise<void>
  },
  panelPause(mode) {
    return ipcRenderer.invoke('panel:pause', mode) as Promise<void>
  },
  panelTranslate(text: string) {
    return ipcRenderer.invoke('panel:translate', text) as Promise<TranslateOutcome>
  },
  panelClose() {
    ipcRenderer.send('panel:close')
  }
}

contextBridge.exposeInMainWorld('zhiyi', api)
