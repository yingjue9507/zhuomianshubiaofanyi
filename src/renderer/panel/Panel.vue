<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { PanelState, TranslateResult } from '../../shared/types'

const state = ref<PanelState | null>(null)
const input = ref('')
const busy = ref(false)
const manualResult = ref<TranslateResult | null>(null)
const manualError = ref('')

const status = computed(() => state.value?.status)
const hoverText = computed(() => {
  const s = status.value
  if (!s) return '—'
  if (!s.hoverEnabled) return '未开启'
  if (s.paused) return s.pauseLabel || '已暂停'
  return '已开启'
})
const hoverOn = computed(() => !!status.value?.hoverEnabled && !status.value?.paused)

const PROVIDER_LABEL: Record<string, string> = {
  'local-dict': '本地词库',
  youdao: '有道',
  mymemory: 'MyMemory',
  google: 'Google',
  baidu: '百度'
}

onMounted(async () => {
  window.zhiyi.onPanelState((s) => {
    state.value = s
  })
  window.zhiyi.onPanelPrefill((t) => {
    input.value = t
    manualResult.value = null
    manualError.value = ''
  })
  try {
    state.value = await window.zhiyi.panelGetState()
  } catch {
    // ignore
  }
})

async function toggleHover(): Promise<void> {
  await window.zhiyi.panelToggleHover()
}

async function pause(mode: '30' | 'restart' | 'resume'): Promise<void> {
  await window.zhiyi.panelPause(mode)
}

async function translate(): Promise<void> {
  const text = input.value.trim()
  if (!text || busy.value) return
  busy.value = true
  manualError.value = ''
  try {
    const out = await window.zhiyi.panelTranslate(text)
    if (out.ok && out.result) {
      manualResult.value = out.result
    } else {
      manualResult.value = null
      manualError.value = out.error || '翻译失败'
    }
  } catch (e) {
    manualError.value = (e as Error).message || '翻译失败'
  } finally {
    busy.value = false
  }
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    void translate()
  }
}

function fmtTime(t: number): string {
  const d = new Date(t)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function providerLabel(r: TranslateResult): string {
  const name = PROVIDER_LABEL[r.provider] || r.provider
  return r.cached ? name + ' · 缓存' : name
}

function close(): void {
  window.zhiyi.panelClose()
}
</script>

<template>
  <div class="wrap">
    <div class="panel">
      <header class="drag">
        <div class="logo"></div>
        <div class="titles">
          <div class="title">指译应用</div>
          <div class="subtitle">原型 v0.1 · 悬停英译中</div>
        </div>
        <button class="close" title="隐藏" @click="close">×</button>
      </header>

      <div class="scroll">
        <!-- 悬停开关 -->
        <section class="box">
          <div class="row">
            <div>
              <div class="label">悬停翻译</div>
              <div class="hint">开启后，鼠标在英文上静止 0.4 秒即显示译文。每次启动默认关闭。</div>
            </div>
            <span class="pill" :class="hoverOn ? 'pill-on' : 'pill-off'">{{ hoverText }}</span>
          </div>
          <div class="row gap">
            <button class="btn primary" @click="toggleHover">
              {{ status?.hoverEnabled ? '关闭悬停翻译' : '开启悬停翻译' }}
            </button>
            <button v-if="!status?.paused" class="btn" @click="pause('30')">暂停 30 分钟</button>
            <button v-if="!status?.paused" class="btn" @click="pause('restart')">暂停到重启</button>
            <button v-if="status?.paused" class="btn primary" @click="pause('resume')">恢复</button>
          </div>
          <div class="kv">
            <span>取词助手</span>
            <span :class="status?.helperRunning ? 'ok' : 'bad'">
              {{ status?.helperRunning ? '运行中' : '未运行' + (status?.helperError ? '：' + status.helperError : '') }}
            </span>
          </div>
          <div v-if="status?.shortcutErrors?.length" class="kv">
            <span>快捷键</span>
            <span class="bad">{{ status.shortcutErrors.join('；') }}</span>
          </div>
          <div v-if="status" class="kv">
            <span>在线通道</span>
            <span class="channels">
              <span
                v-for="(h, name) in status.providerHealth"
                :key="name"
                class="ch"
                :class="h.cooldownLeftMs > 0 ? 'ch-bad' : h.ok ? 'ch-ok' : 'ch-warn'"
                >{{ PROVIDER_LABEL[name] || name
                }}<template v-if="h.cooldownLeftMs > 0">（冷却 {{ Math.ceil(h.cooldownLeftMs / 1000) }}s）</template></span
              >
            </span>
          </div>
        </section>

        <!-- 快捷键 -->
        <section class="box">
          <div class="label">快捷键</div>
          <div class="keys">
            <div class="keyrow"><kbd>{{ state?.settings.shortcuts.toggleHover || 'Alt+D' }}</kbd><span>开关悬停翻译（左键单击托盘图标同效）</span></div>
            <div class="keyrow"><kbd>{{ state?.settings.shortcuts.selection || 'Alt+S' }}</kbd><span>翻译选中文字（读取失败时模拟 Ctrl+C）</span></div>
            <div class="keyrow"><kbd>{{ state?.settings.shortcuts.panel || 'Alt+X' }}</kbd><span>显示/隐藏本窗口（双击托盘图标同效）</span></div>
            <div class="keyrow"><kbd>Esc</kbd><span>关闭结果卡片</span></div>
          </div>
        </section>

        <!-- 手动翻译 -->
        <section class="box">
          <div class="label">手动翻译（主翻译框原型）</div>
          <textarea
            v-model="input"
            class="input"
            rows="2"
            placeholder="输入英文单词或句子，例如 hover 或 Hello world."
            @keydown="onKeydown"
          ></textarea>
          <div class="row gap">
            <button class="btn primary" :disabled="busy" @click="translate">
              {{ busy ? '翻译中…' : '翻译（Ctrl+Enter）' }}
            </button>
          </div>
          <div v-if="manualError" class="error">{{ manualError }}</div>
          <div v-if="manualResult" class="result">
            <div class="result-head">
              <span class="chip">{{ providerLabel(manualResult) }}</span>
              <span v-if="manualResult.elapsedMs != null" class="ms">{{ manualResult.elapsedMs }} ms</span>
            </div>
            <div v-if="manualResult.phonetic" class="phonetic">/{{ manualResult.phonetic }}/</div>
            <div v-if="manualResult.meanings?.length" class="meanings">
              <div v-for="(m, i) in manualResult.meanings" :key="i">{{ m }}</div>
            </div>
            <div class="translation">{{ manualResult.text }}</div>
          </div>
        </section>

        <!-- 调试日志 -->
        <section class="box">
          <div class="label">调试日志</div>
          <div class="logs">
            <div v-for="(l, i) in [...(state?.logs || [])].reverse()" :key="i" class="logline">
              <span class="lt">{{ fmtTime(l.t) }}</span>
              <span class="lk" :class="'lk-' + l.kind">{{ l.kind }}</span>
              <span class="lm">{{ l.msg }}</span>
            </div>
            <div v-if="!state?.logs?.length" class="hint">暂无日志</div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style>
html,
body {
  margin: 0;
  padding: 0;
  background: transparent;
  overflow: hidden;
  font-family: 'Segoe UI', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif;
  color: #0f172a;
  user-select: none;
}
* {
  box-sizing: border-box;
}
</style>

<style scoped>
.wrap {
  width: 100vw;
  height: 100vh;
  padding: 10px;
}
.panel {
  width: 100%;
  height: 100%;
  background: #f4f7fc;
  border-radius: 16px;
  border: 1px solid rgba(37, 99, 235, 0.15);
  box-shadow: 0 10px 34px rgba(15, 23, 42, 0.22);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.drag {
  -webkit-app-region: drag;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px 12px;
  background: linear-gradient(135deg, #2563eb, #06b6d4);
  color: #fff;
}
.logo {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.22);
  border: 1px solid rgba(255, 255, 255, 0.4);
  flex: none;
}
.titles {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 16px;
  font-weight: 600;
  line-height: 20px;
}
.subtitle {
  font-size: 11.5px;
  opacity: 0.9;
}
.close {
  -webkit-app-region: no-drag;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.close:hover {
  background: rgba(255, 255, 255, 0.32);
}
.scroll {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.box {
  background: #fff;
  border-radius: 12px;
  padding: 12px;
  border: 1px solid rgba(15, 23, 42, 0.06);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.row.gap {
  justify-content: flex-start;
  flex-wrap: wrap;
}
.label {
  font-size: 13px;
  font-weight: 600;
  color: #0f172a;
}
.hint {
  font-size: 11.5px;
  color: #64748b;
  line-height: 16px;
}
.pill {
  flex: none;
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.pill-on {
  background: rgba(16, 185, 129, 0.14);
  color: #047857;
}
.pill-off {
  background: rgba(100, 116, 139, 0.14);
  color: #475569;
}
.btn {
  border: 1px solid rgba(15, 23, 42, 0.14);
  background: #fff;
  color: #334155;
  font-size: 12.5px;
  padding: 6px 12px;
  border-radius: 8px;
  cursor: pointer;
  font-family: inherit;
}
.btn:hover {
  background: #f1f5f9;
}
.btn.primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
  font-weight: 500;
}
.btn.primary:hover {
  background: #1d4ed8;
}
.btn:disabled {
  opacity: 0.6;
  cursor: default;
}
.kv {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: #475569;
}
.ok {
  color: #047857;
}
.bad {
  color: #b91c1c;
}
.channels {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.ch {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
}
.ch-ok {
  background: rgba(16, 185, 129, 0.14);
  color: #047857;
}
.ch-bad {
  background: rgba(239, 68, 68, 0.14);
  color: #b91c1c;
}
.ch-warn {
  background: rgba(245, 158, 11, 0.16);
  color: #b45309;
}
.keys {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.keyrow {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #334155;
}
kbd {
  flex: none;
  min-width: 54px;
  text-align: center;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 600;
  background: #eef2f7;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-bottom-width: 2px;
  border-radius: 6px;
  padding: 2px 6px;
  color: #1e293b;
}
.input {
  width: 100%;
  resize: none;
  border: 1px solid rgba(15, 23, 42, 0.14);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
  font-family: inherit;
  color: #0f172a;
  outline: none;
  user-select: text;
}
.input:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15);
}
.error {
  font-size: 12.5px;
  color: #b91c1c;
}
.result {
  background: #f8fafc;
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.result-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.chip {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(37, 99, 235, 0.1);
  color: #1d4ed8;
}
.ms {
  font-size: 11px;
  color: #64748b;
}
.phonetic {
  font-size: 12px;
  color: #64748b;
}
.meanings {
  font-size: 12.5px;
  color: #334155;
  line-height: 18px;
}
.translation {
  font-size: 14.5px;
  line-height: 21px;
  color: #0f172a;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}
.logs {
  max-height: 148px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11.5px;
  font-family: Consolas, 'Cascadia Mono', monospace;
}
.logline {
  display: flex;
  gap: 6px;
  line-height: 16px;
}
.lt {
  flex: none;
  color: #94a3b8;
}
.lk {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  background: #eef2f7;
  color: #475569;
  font-size: 10.5px;
  line-height: 16px;
}
.lk-translate {
  background: rgba(37, 99, 235, 0.1);
  color: #1d4ed8;
}
.lk-hover {
  background: rgba(6, 182, 212, 0.14);
  color: #0e7490;
}
.lk-error {
  background: rgba(239, 68, 68, 0.14);
  color: #b91c1c;
}
.lm {
  color: #334155;
  word-break: break-all;
}
</style>
