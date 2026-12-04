// 所有数据都存在这个浏览器的 localStorage 里，不上传。
const K = {
  settings: 'tt.settings',
  health: 'tt.health',
  log: 'tt.log',
  plan: 'tt.plan',
  today: 'tt.today',
}

export const MODELS = [
  { id: 'deepseek-flash', label: 'deepseek-flash（快、便宜）' },
  { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro（更强，慢一些、贵一些）' },
]

export const DEFAULT_PROFILE = {
  goal: '减脂',
  level: '有一些经验',
  daysPerWeek: 3,
  minutes: 60,
  place: '健身房',
  equipment: '',
  age: '',
  sex: '',
  height: '',
  weight: '',
  limits: '',
  notes: '',
}

function read(key, fallback) {
  try {
    const s = localStorage.getItem(key)
    return s == null ? fallback : JSON.parse(s)
  } catch (e) {
    return fallback
  }
}

function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (e) {
    console.error('[traintutor] 保存失败', key, e)
    return false
  }
}

export function getSettings() {
  const s = read(K.settings, {})
  return {
    apiKey: s.apiKey || '',
    model: s.model || 'deepseek-flash',
    thinking: !!s.thinking,
    profile: Object.assign({}, DEFAULT_PROFILE, s.profile || {}),
  }
}
export const saveSettings = (s) => write(K.settings, s)

export const getHealth = () => read(K.health, null)
export const saveHealth = (h) => write(K.health, h)

/** 训练记录：[{id, date, parts[], items[{name, sets, reps, weight}], minutes, feel, note}] */
export const getLog = () => read(K.log, [])
export const saveLog = (log) => write(K.log, log.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)))

export const getPlan = () => read(K.plan, null)
export const savePlan = (p) => write(K.plan, p)

/** 今天的状态与今日建议：{date, state{}, suggestion, at} */
export function getToday(date) {
  const t = read(K.today, null)
  return t && t.date === date ? t : { date, state: null, suggestion: null, at: null }
}
export const saveToday = (t) => write(K.today, t)

/** 备份（不含密钥） */
export function exportAll() {
  const s = getSettings()
  return {
    app: 'traintutor',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: { model: s.model, thinking: s.thinking, profile: s.profile },
    log: getLog(),
    plan: getPlan(),
    health: getHealth(),
  }
}

export function importAll(data) {
  if (!data || data.app !== 'traintutor') throw new Error('这不是训练助手的备份文件。')
  const s = getSettings()
  if (data.settings) {
    saveSettings({ apiKey: s.apiKey, model: data.settings.model || s.model, thinking: !!data.settings.thinking, profile: Object.assign({}, DEFAULT_PROFILE, data.settings.profile || {}) })
  }
  if (Array.isArray(data.log)) {
    // 合并：同一 id 以备份为准
    const byId = new Map(getLog().map((e) => [e.id, e]))
    for (const e of data.log) if (e && e.id && e.date) byId.set(e.id, e)
    saveLog([...byId.values()])
  }
  if (data.plan) savePlan(data.plan)
  if (data.health) saveHealth(data.health)
}

export function clearAll() {
  for (const k of Object.values(K)) localStorage.removeItem(k)
}
