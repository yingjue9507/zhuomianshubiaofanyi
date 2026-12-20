<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CardPayload } from '../../shared/types'

const payload = ref<CardPayload | null>(null)
const copied = ref(false)
const wrapEl = ref<HTMLDivElement | null>(null)
let ro: ResizeObserver | null = null
let copyTimer: ReturnType<typeof setTimeout> | null = null

const PROVIDER_LABEL: Record<string, string> = {
  'local-dict': '本地词库',
  youdao: '有道',
  mymemory: 'MyMemory',
  google: 'Google',
  baidu: '百度'
}

const providerLabel = computed(() => {
  const r = payload.value?.result
  if (!r) return ''
  const name = PROVIDER_LABEL[r.provider] || r.provider
  return r.cached ? name + ' · 缓存' : name
})

const pillLabel = computed(() => {
  const o = payload.value?.original || ''
  return o || '翻译中…'
})

const extraMeanings = computed(() => {
  const r = payload.value?.result
  if (!r || !r.meanings) return []
  const t = r.text.trim()
  return r.meanings.filter((m) => m.trim() && m.trim() !== t)
})

onMounted(() => {
  window.zhiyi.onCardUpdate((p) => {
    payload.value = p
    if (p.status !== 'done') copied.value = false
    void nextTick(measure)
  })
  ro = new ResizeObserver(() => measure())
  watch(wrapEl, (el, prev) => {
    if (prev) ro?.unobserve(prev)
    if (el) {
      ro?.observe(el)
      measure()
    }
  })
})

onBeforeUnmount(() => {
  ro?.disconnect()
  if (copyTimer) clearTimeout(copyTimer)
})

function measure(): void {
  const el = wrapEl.value
  if (!el) return
  const r = el.getBoundingClientRect()
  if (r.width > 0 && r.height > 0) {
    window.zhiyi.cardResize(Math.ceil(r.width), Math.ceil(r.height))
  }
}

function enter(): void {
  window.zhiyi.cardPointer(true)
}

function leave(): void {
  window.zhiyi.cardPointer(false)
}

function act(a: 'copy' | 'pin' | 'close' | 'more' | 'retry'): void {
  if (a === 'copy') {
    copied.value = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copied.value = false), 1200)
  }
  window.zhiyi.cardAction(a)
}
</script>

<template>
  <div v-if="payload" ref="wrapEl" class="wrap" @mouseenter="enter" @mouseleave="leave">
    <div v-if="payload.status === 'loading'" class="pill">
      <span class="spinner"></span>
      <span class="pill-text">{{ pillLabel }}</span>
      <span v-if="payload.original" class="pill-state">翻译中</span>
    </div>

    <div v-else class="card">
      <div class="head">
        <span class="read-tag">读取</span>
        <div class="original" :title="payload.original">{{ payload.original }}</div>
        <span v-if="providerLabel" class="chip">{{ providerLabel }}</span>
      </div>

      <div v-if="payload.status === 'error' || payload.status === 'offline'" class="message">
        <span>{{ payload.message || '翻译失败' }}</span>
        <button class="link" @click="act('retry')">重试</button>
      </div>

      <div v-else-if="payload.result" class="body">
        <div v-if="payload.result.phonetic" class="phonetic">/{{ payload.result.phonetic }}/</div>
        <div v-if="extraMeanings.length" class="meanings">
          <div v-for="(m, i) in extraMeanings" :key="i" class="meaning">{{ m }}</div>
        </div>
        <div class="translation">{{ payload.result.text }}</div>
      </div>

      <div class="foot">
        <button class="btn primary" @click="act('copy')">{{ copied ? '已复制' : '复制译文' }}</button>
        <button class="btn" :class="{ active: payload.pinned }" @click="act('pin')">
          {{ payload.pinned ? '已固定' : '固定' }}
        </button>
        <button class="btn" @click="act('more')">主框</button>
        <button class="btn ghost" @click="act('close')">关闭</button>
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
  cursor: default;
}
* {
  box-sizing: border-box;
}
</style>

<style scoped>
.wrap {
  display: inline-block;
  padding: 10px;
  vertical-align: top;
}
.card {
  width: 320px;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid rgba(37, 99, 235, 0.18);
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
  padding: 10px 12px 8px;
}
.head {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 6px;
}
.read-tag {
  flex: none;
  font-size: 11px;
  line-height: 18px;
  padding: 0 5px;
  border-radius: 4px;
  background: #f1f5f9;
  color: #64748b;
}
.original {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  word-break: break-word;
}
.chip {
  flex: none;
  font-size: 11px;
  line-height: 18px;
  padding: 0 6px;
  border-radius: 8px;
  background: rgba(37, 99, 235, 0.1);
  color: #1d4ed8;
  white-space: nowrap;
}
.pill-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}
.pill-state {
  flex: none;
  color: #64748b;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 320px;
  padding: 5px 11px 5px 9px;
  background: rgba(255, 255, 255, 0.98);
  border: 1px solid rgba(37, 99, 235, 0.28);
  border-radius: 999px;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.2);
  font-size: 12px;
  line-height: 16px;
  color: #1d4ed8;
  white-space: nowrap;
}
.spinner {
  width: 12px;
  height: 12px;
  border: 2px solid rgba(37, 99, 235, 0.25);
  border-top-color: #2563eb;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  flex: none;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.message {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #b91c1c;
  padding: 6px 0;
  flex-wrap: wrap;
}
.link {
  border: none;
  background: none;
  color: #2563eb;
  font-size: 13px;
  cursor: pointer;
  padding: 0;
}
.phonetic {
  font-size: 12px;
  color: #64748b;
  margin-bottom: 2px;
}
.meaning {
  font-size: 12.5px;
  line-height: 18px;
  color: #334155;
}
.translation {
  margin-top: 4px;
  font-size: 15px;
  line-height: 22px;
  color: #0f172a;
  white-space: pre-wrap;
  word-break: break-word;
  font-weight: 500;
  user-select: text;
}
.foot {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid rgba(15, 23, 42, 0.07);
}
.btn {
  border: 1px solid rgba(15, 23, 42, 0.12);
  background: #fff;
  color: #334155;
  font-size: 12px;
  line-height: 16px;
  padding: 4px 9px;
  border-radius: 7px;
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
}
.btn.primary:hover {
  background: #1d4ed8;
}
.btn.active {
  background: rgba(37, 99, 235, 0.1);
  border-color: rgba(37, 99, 235, 0.4);
  color: #1d4ed8;
}
.btn.ghost {
  margin-left: auto;
  border-color: transparent;
  background: transparent;
  color: #64748b;
}
.btn.ghost:hover {
  background: #f1f5f9;
}
</style>
