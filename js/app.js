// 入口：底部标签切换页面
import { todayStr } from './util.js'
import * as today from './views/today.js'
import * as plan from './views/plan.js'
import * as log from './views/log.js'
import * as data from './views/data.js'
import * as settings from './views/settings.js'

const VIEWS = { today, plan, log, data, settings }
const root = document.getElementById('view')

const ctx = {
  today: todayStr(),
  /** 记录页要预先填好的内容（从今日建议或计划带过去） */
  logDraft: null,
  go(tab, opts = {}) {
    if (opts.logDraft) ctx.logDraft = opts.logDraft
    if (location.hash !== '#' + tab) location.hash = tab
    else render()
  },
  render: () => render(),
}

function current() {
  const h = location.hash.slice(1)
  return VIEWS[h] ? h : 'today'
}

function render() {
  ctx.today = todayStr()
  const tab = current()
  for (const a of document.querySelectorAll('.tabs a')) a.classList.toggle('on', a.dataset.tab === tab)
  root.innerHTML = ''
  VIEWS[tab].render(root, ctx)
  window.scrollTo(0, 0)
}

window.addEventListener('hashchange', render)
// 过了午夜回到页面时刷新日期
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayStr() !== ctx.today) render()
})
render()
