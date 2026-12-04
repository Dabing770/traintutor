// 入口：底部标签切换页面
import { todayStr, toast } from './util.js'
import { decodePayload } from './lib/shortcut.js'
import { importShortcutText } from './sync.js'
import * as today from './views/today.js'
import * as plan from './views/plan.js'
import * as log from './views/log.js'
import * as data from './views/data.js'
import * as settings from './views/settings.js'
import * as guide from './views/guide.js'

const VIEWS = { today, plan, log, data, settings, guide }
const TAB_OF = { guide: 'data' }
const root = document.getElementById('view')

const ctx = {
  today: todayStr(),
  /** 记录页要预先填好的内容（从今日建议或计划带过去） */
  logDraft: null,
  /** 数据页突出显示“从剪贴板导入” */
  pasteMode: false,
  go(tab, opts = {}) {
    if (opts.logDraft) ctx.logDraft = opts.logDraft
    if (location.hash !== '#' + tab) location.hash = tab
    else render()
  },
  render: () => render(),
}

/** 快捷指令打开的网址：#hk=<数据> 直接导入；#paste 去数据页从剪贴板导入 */
function takeShortcutHash() {
  const h = location.hash
  const base = location.pathname + location.search
  if (h.startsWith('#hk=')) {
    history.replaceState(null, '', base + '#today') // 立刻从地址栏去掉健康数据
    try {
      toast(importShortcutText(decodePayload(h.slice(4))), 3500)
    } catch (e) {
      toast('同步失败：' + e.message, 8000)
    }
  } else if (h === '#paste') {
    history.replaceState(null, '', base + '#data')
    ctx.pasteMode = true
  }
}

function current() {
  const h = location.hash.slice(1)
  return VIEWS[h] ? h : 'today'
}

function render() {
  takeShortcutHash()
  ctx.today = todayStr()
  const tab = current()
  for (const a of document.querySelectorAll('.tabs a')) a.classList.toggle('on', a.dataset.tab === (TAB_OF[tab] || tab))
  root.innerHTML = ''
  VIEWS[tab].render(root, ctx)
  ctx.pasteMode = false
  window.scrollTo(0, 0)
}

window.addEventListener('hashchange', render)
// 过了午夜回到页面时刷新日期
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayStr() !== ctx.today) render()
})
render()
