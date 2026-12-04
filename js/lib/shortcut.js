// 读取 iPhone「快捷指令」发来的健康数据，并合并进已有的健康数据。
//
// 快捷指令生成的文字格式（每种数据一段，每列是一串按行排列的值）：
//   [sleep]  #start … #end … #value … #source …
//   [hrv]    #start … #value …
//   [rhr]    #start … #value …
//   [weight] #start … #value … #unit …
import { summarizeNight } from './health.js'

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10)

/**
 * 把日期文字解析成“钟面时间”毫秒数（当作 UTC，忽略时区，和导出文件的处理一致）。
 * 支持 ISO 8601（推荐）、中文“2026年12月4日 上午8:05”、“2026/12/4 8:05”、“4.12.2026 klo 8.05”等。
 */
export function parseWallDate(s) {
  if (!s) return null
  const t = String(s).trim()
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))
  m = t.match(/^(\d{4})\s*[年/.]\s*(\d{1,2})\s*[月/.]\s*(\d{1,2})\s*日?\s*(?:(上午|下午|凌晨|早上|中午|晚上|AM|PM|am|pm)\s*)?(\d{1,2})?[:.：]?(\d{2})?(?:[:.](\d{2}))?\s*(AM|PM|am|pm)?/)
  if (!m) {
    // 日.月.年（芬兰等地区格式），例如 4.12.2026 klo 8.05
    const f = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\D+(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?)?/)
    if (f) return Date.UTC(+f[3], +f[2] - 1, +f[1], +(f[4] || 0), +(f[5] || 0), +(f[6] || 0))
    const en = Date.parse(t.replace(/\s+at\s+/i, ' '))
    if (Number.isFinite(en)) { const d = new Date(en); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) }
    return null
  }
  let h = +(m[5] || 0)
  const ap = (m[4] || m[8] || '').toLowerCase()
  if ((ap === '下午' || ap === '晚上' || ap === 'pm') && h < 12) h += 12
  if ((ap === '中午') && h < 11) h += 12
  if ((ap === '上午' || ap === '凌晨' || ap === '早上' || ap === 'am') && h === 12) h = 0
  return Date.UTC(+m[1], +m[2] - 1, +m[3], h, +(m[6] || 0), +(m[7] || 0))
}

/** "52,3" / "52.3 ms" / "1 234" → 数字 */
export function parseNumber(s) {
  if (s == null) return NaN
  let t = String(s).replace(/[\s  ]/g, '')
  const m = t.match(/-?[\d.,]+/)
  if (!m) return NaN
  t = m[0]
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '')
  else t = t.replace(',', '.')
  return parseFloat(t)
}

/** 睡眠的值：英文、中文或数字 0—5 */
export function sleepStage(v) {
  const s = String(v || '').trim().toLowerCase()
  if (/^\d$/.test(s)) return ['inBed', 'unspec', 'awake', 'core', 'deep', 'rem'][+s] || null
  if (s.includes('deep') || s.includes('深')) return 'deep'
  if (s.includes('rem') || s.includes('快速') || s.includes('眼动') || s.includes('动眼')) return 'rem'
  if (s.includes('core') || s.includes('核心') || s.includes('浅')) return 'core'
  if (s.includes('awake') || s.includes('清醒') || s.includes('醒着') || s.includes('hereillä')) return 'awake'
  if (s.includes('in bed') || s.includes('inbed') || s.includes('卧床') || s.includes('在床')) return 'inBed'
  if (s.includes('asleep') || s.includes('睡')) return 'unspec'
  return null
}

/** 拆成 {段名: {列名: [行]}} */
function sections(text) {
  const out = {}
  let sec = null
  let col = null
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const s = line.match(/^\[\s*([a-z]+)\s*\]$/i)
    if (s) { sec = out[s[1].toLowerCase()] = out[s[1].toLowerCase()] || {}; col = null; continue }
    const c = line.match(/^#\s*([a-z]+)$/i)
    if (c && sec) { col = sec[c[1].toLowerCase()] = []; continue }
    if (sec && col) col.push(line)
  }
  return out
}

/** 日期列：用正则逐个取出，不怕分隔符是换行还是逗号 */
function dates(lines) {
  if (!lines) return []
  const iso = lines.join('\n').match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g)
  if (iso && iso.length >= lines.length) return iso.map(parseWallDate)
  return lines.map(parseWallDate)
}

export function looksLikeShortcutData(text) {
  return /\[\s*(sleep|hrv|rhr|weight)\s*\]/i.test(String(text || ''))
}

/**
 * 解析快捷指令文字，得到和导出文件同样结构的健康数据（没有运动记录和步数）。
 * 日期看不懂时抛出错误，提示把日期格式设成 ISO 8601。
 */
export function parseShortcutText(text, { now = new Date(), windowDays = 90 } = {}) {
  const sec = sections(text)
  if (!Object.keys(sec).length) throw new Error('没有认出快捷指令的数据。请检查快捷指令里的文本是否以 [sleep]、[hrv] 等开头。')
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const cutoff = dayOf(today - windowDays * 86400000)
  let bad = 0
  let records = 0
  const days = {}
  const touch = (d) => days[d] || (days[d] = {})

  // 心率变异性、静息心率：按天平均
  for (const [key, metric] of [['hrv', 'hrv'], ['rhr', 'rhr']]) {
    const s = sec[key]
    if (!s) continue
    const st = dates(s.start)
    const vals = (s.value || []).map(parseNumber)
    const acc = {}
    for (let i = 0; i < Math.min(st.length, vals.length); i++) {
      if (st[i] == null) { bad++; continue }
      if (!Number.isFinite(vals[i])) continue
      const d = dayOf(st[i])
      if (d < cutoff) continue
      records++
      const a = acc[d] || (acc[d] = [0, 0])
      a[0] += vals[i]
      a[1]++
    }
    for (const [d, [sum, n]] of Object.entries(acc)) touch(d)[metric] = Math.round((sum / n) * 10) / 10
  }

  // 睡眠：按晚分组（傍晚 18 点以后结束的算第二天那一晚），复用导出文件的汇总逻辑
  const sleep = {}
  if (sec.sleep) {
    const s = sec.sleep
    const st = dates(s.start)
    const en = dates(s.end)
    const vals = s.value || []
    const srcs = s.source || []
    const nights = new Map()
    const n = Math.min(st.length, en.length, vals.length)
    for (let i = 0; i < n; i++) {
      if (st[i] == null || en[i] == null) { bad++; continue }
      const stage = sleepStage(vals[i])
      if (!stage || !(en[i] > st[i])) continue
      const night = dayOf(en[i] + 6 * 3600000)
      if (night < cutoff) continue
      records++
      let bySrc = nights.get(night)
      if (!bySrc) nights.set(night, (bySrc = new Map()))
      const src = srcs.length === n ? srcs[i] : '快捷指令'
      let segs = bySrc.get(src)
      if (!segs) bySrc.set(src, (segs = []))
      segs.push([st[i], en[i], stage])
    }
    for (const [night, bySrc] of nights) {
      const sum = summarizeNight(bySrc)
      if (sum) sleep[night] = sum
    }
  }

  // 体重：最近一次
  const latest = {}
  if (sec.weight) {
    const s = sec.weight
    const st = dates(s.start)
    const vals = (s.value || []).map(parseNumber)
    const unit = String((s.unit || [])[0] || 'kg').toLowerCase()
    let best = null
    for (let i = 0; i < Math.min(st.length, vals.length); i++) {
      if (st[i] == null || !Number.isFinite(vals[i])) continue
      if (!best || st[i] > best.t) best = { t: st[i], v: vals[i] }
    }
    if (best) {
      const kg = unit.includes('lb') || unit.includes('磅') ? best.v * 0.45359237 : unit === 'g' || unit === '克' ? best.v / 1000 : best.v
      latest.weight = { v: Math.round(kg * 10) / 10, date: dayOf(best.t) }
      records++
    }
  }

  if (bad && !records) throw new Error('快捷指令发来的日期格式没认出来。请在快捷指令里把「开始日期」「结束日期」的日期格式设为 ISO 8601，并打开「包括 ISO 8601 时间」。')
  if (!records) throw new Error('快捷指令发来的数据是空的。请确认第一次运行时允许了读取健康数据，并且手表有记录睡眠和心率。')

  const all = Object.keys(days).concat(Object.keys(sleep)).sort()
  return {
    meta: {
      source: 'shortcut',
      fileName: null,
      exportDate: null,
      importedAt: now.toISOString(),
      records,
      skipped: bad,
      windowDays,
      from: all[0] || null,
      to: all[all.length - 1] || null,
      birthDate: null,
      sex: null,
    },
    days,
    sleep,
    workouts: [],
    latest,
  }
}

/** 把快捷指令的新数据合并进已有数据（保留导出文件里才有的步数、运动记录等） */
export function mergeHealth(old, fresh, windowDays = 90) {
  if (!old) return { ...fresh, meta: { ...fresh.meta, syncedAt: fresh.meta.importedAt } }
  const out = JSON.parse(JSON.stringify(old))
  for (const [d, v] of Object.entries(fresh.days)) out.days[d] = { ...(out.days[d] || {}), ...v }
  for (const [n, v] of Object.entries(fresh.sleep)) out.sleep[n] = v
  for (const [k, v] of Object.entries(fresh.latest)) if (!out.latest[k] || v.date >= out.latest[k].date) out.latest[k] = v
  const to = [out.meta.to, fresh.meta.to].filter(Boolean).sort().pop() || null
  // 只留最近 windowDays 天
  if (to) {
    const t = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10))
    const cut = new Date(t - windowDays * 86400000).toISOString().slice(0, 10)
    for (const d of Object.keys(out.days)) if (d < cut) delete out.days[d]
    for (const d of Object.keys(out.sleep)) if (d < cut) delete out.sleep[d]
    out.workouts = out.workouts.filter((w) => w.start.slice(0, 10) >= cut)
  }
  const all = Object.keys(out.days).concat(Object.keys(out.sleep), out.workouts.map((w) => w.start.slice(0, 10))).sort()
  out.meta = { ...out.meta, from: all[0] || null, to, syncedAt: fresh.meta.importedAt }
  return out
}

/** 导入完整导出文件时，保留之前快捷指令同步的数据：比导出文件新的日子照搬，导出文件缺的项目补上 */
export function keepNewer(base, prev) {
  if (!prev || !base.meta.to) return base
  const out = JSON.parse(JSON.stringify(base))
  const end = base.meta.to
  for (const [d, v] of Object.entries(prev.days || {})) out.days[d] = d > end ? v : { ...v, ...(out.days[d] || {}) }
  for (const [n, v] of Object.entries(prev.sleep || {})) if (n > end || !out.sleep[n]) out.sleep[n] = v
  const cut = out.meta.windowDays ? new Date(Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, +end.slice(8, 10)) - out.meta.windowDays * 86400000).toISOString().slice(0, 10) : null
  if (cut) {
    for (const d of Object.keys(out.days)) if (d < cut) delete out.days[d]
    for (const d of Object.keys(out.sleep)) if (d < cut) delete out.sleep[d]
  }
  for (const [k, v] of Object.entries(prev.latest || {})) if (!out.latest[k] || v.date > out.latest[k].date) out.latest[k] = v
  const all = Object.keys(out.days).concat(Object.keys(out.sleep)).sort()
  if (all.length && all[all.length - 1] > out.meta.to) out.meta.to = all[all.length - 1]
  if (prev.meta && prev.meta.syncedAt) out.meta.syncedAt = prev.meta.syncedAt
  return out
}

/** 网址 # 后面的内容 → 文字（支持 URL 编码和 Base64） */
export function decodePayload(p) {
  let s = String(p || '')
  if (/%[0-9a-f]{2}/i.test(s)) {
    try { s = decodeURIComponent(s.replace(/\+/g, '%2B')) } catch (e) { /* 留给下面 */ }
  }
  if (looksLikeShortcutData(s)) return s
  // Base64（可能带换行或 URL 安全字符）
  try {
    const b = atob(s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(b, (c) => c.charCodeAt(0))
    const t = new TextDecoder('utf-8').decode(bytes)
    if (looksLikeShortcutData(t)) return t
  } catch (e) { /* 不是 Base64 */ }
  return s
}
