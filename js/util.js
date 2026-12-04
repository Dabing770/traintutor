// 小工具：转义、日期、格式化

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

const pad = (n) => String(n).padStart(2, '0')

/** 本地日期 'YYYY-MM-DD' */
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const toUTC = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))

export function addDays(s, n) {
  return new Date(toUTC(s) + n * 86400000).toISOString().slice(0, 10)
}

/** b - a 的天数 */
export function daysBetween(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000)
}

const WD = ['日', '一', '二', '三', '四', '五', '六']
export function weekday(s) {
  return '周' + WD[new Date(toUTC(s)).getUTCDay()]
}

/** '12-04 周五' */
export function shortDate(s) {
  return `${+s.slice(5, 7)}-${pad(+s.slice(8, 10))} ${weekday(s)}`
}

/** 分钟 → '7小时12分' */
export function fmtMin(min) {
  if (min == null) return '—'
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h ? `${h}小时${m ? m + '分' : ''}` : `${m}分`
}

/** 分钟 → '7.2h' */
export const hours = (min) => (min == null ? '—' : (min / 60).toFixed(1) + 'h')

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

export function relDays(n) {
  if (n === 0) return '今天'
  if (n === 1) return '昨天'
  if (n === 2) return '前天'
  return `${n} 天前`
}

/** 简单的提示条 */
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast')
  if (!el) return
  el.textContent = msg
  el.classList.add('show')
  clearTimeout(toast.t)
  toast.t = setTimeout(() => el.classList.remove('show'), ms)
}

/** 下载一个文本文件 */
export function download(name, text, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000)
}
