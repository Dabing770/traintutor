// 从健康数据和训练记录里算出给人看、给 AI 看的摘要
import { addDays, daysBetween } from './util.js'

export const PARTS = ['胸', '背', '肩', '腿', '臀', '手臂', '核心', '全身', '有氧']

export const EXERCISES = {
  胸: ['杠铃卧推', '哑铃卧推', '上斜哑铃卧推', '器械推胸', '绳索夹胸', '双杠臂屈伸', '俯卧撑'],
  背: ['引体向上', '高位下拉', '杠铃划船', '哑铃单臂划船', '坐姿绳索划船', '硬拉', '直臂下压'],
  肩: ['杠铃推举', '哑铃推举', '哑铃侧平举', '绳索面拉', '反向飞鸟'],
  腿: ['杠铃深蹲', '腿举', '罗马尼亚硬拉', '弓步蹲', '保加利亚分腿蹲', '腿屈伸', '腿弯举', '提踵'],
  臀: ['臀推', '臀桥', '绳索后踢', '髋外展'],
  手臂: ['杠铃弯举', '哑铃弯举', '锤式弯举', '绳索下压', '窄距卧推', '过头臂屈伸'],
  核心: ['平板支撑', '卷腹', '悬垂举腿', '健腹轮', '死虫', '侧平板'],
  全身: ['壶铃摆', '波比跳', '农夫行走', '药球砸地'],
  有氧: ['跑步机', '椭圆机', '动感单车', '划船机', '爬楼机', '户外跑', '跳绳', '快走'],
}
export const ALL_EXERCISES = [...new Set(Object.values(EXERCISES).flat())]

export const WORKOUT_ZH = {
  TraditionalStrengthTraining: '传统力量训练', FunctionalStrengthTraining: '功能性力量训练', CoreTraining: '核心训练',
  HighIntensityIntervalTraining: '高强度间歇训练', MixedCardio: '混合有氧', CrossTraining: '交叉训练',
  Running: '跑步', Walking: '步行', Hiking: '徒步', Cycling: '骑行', Swimming: '游泳', Elliptical: '椭圆机',
  Rowing: '划船', StairClimbing: '爬楼', Stairs: '爬楼梯', StepTraining: '踏板训练', JumpRope: '跳绳',
  Yoga: '瑜伽', Pilates: '普拉提', Flexibility: '柔韧性训练', Cooldown: '放松', MindAndBody: '身心训练',
  Soccer: '足球', Basketball: '篮球', Volleyball: '排球', Handball: '手球', Tennis: '网球', Badminton: '羽毛球',
  TableTennis: '乒乓球', MartialArts: '武术', Boxing: '拳击', Kickboxing: '踢拳', Wrestling: '摔跤',
  Climbing: '攀岩', Dance: '舞蹈', SocialDance: '交际舞', CardioDance: '有氧舞蹈', Skating: '滑冰',
  SnowSports: '雪上运动', DownhillSkiing: '高山滑雪', CrossCountrySkiing: '越野滑雪', Snowboarding: '单板滑雪',
  Other: '其他运动',
}
export const workoutName = (t) => WORKOUT_ZH[t] || t

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** 健康数据摘要：today 是本地日期 */
export function healthSummary(h, today) {
  if (!h) return null
  const end = h.meta.to || today
  const age = daysBetween(end, today)
  const dayKeys = Object.keys(h.days).sort()
  const vals = (metric, from, to) => dayKeys.filter((d) => d >= from && d <= to).map((d) => h.days[d][metric]).filter((v) => v != null)
  const last = (metric) => {
    for (let i = dayKeys.length - 1; i >= 0; i--) {
      const v = h.days[dayKeys[i]][metric]
      if (v != null) return { v, date: dayKeys[i] }
    }
    return null
  }
  const base = (metric) => mean(vals(metric, addDays(end, -30), end))
  const nights = Object.keys(h.sleep).sort()
  const lastNightKey = nights[nights.length - 1] || null
  const sleep7 = nights.filter((n) => n > addDays(end, -7)).map((n) => h.sleep[n].asleep).filter((v) => v != null)

  return {
    end,
    age,
    stale: age > 2,
    lastNight: lastNightKey ? { date: lastNightKey, ...h.sleep[lastNightKey] } : null,
    sleep7: mean(sleep7),
    hrv: { last: last('hrv'), base: base('hrv'), recent3: mean(vals('hrv', addDays(end, -2), end)) },
    rhr: { last: last('rhr'), base: base('rhr'), recent3: mean(vals('rhr', addDays(end, -2), end)) },
    steps7: mean(vals('steps', addDays(end, -6), end)),
  }
}

/** 最近 n 天（截至健康数据最后一天）的逐日表 */
export function recentDays(h, n = 14) {
  if (!h) return []
  const end = h.meta.to
  const rows = []
  for (let i = n - 1; i >= 0; i--) {
    const d = addDays(end, -i)
    const day = h.days[d] || {}
    const s = h.sleep[d] || {}
    const ws = h.workouts.filter((w) => w.start.slice(0, 10) === d)
    if (!Object.keys(day).length && !Object.keys(s).length && !ws.length) continue
    rows.push({ date: d, ...day, sleep: s, workouts: ws })
  }
  return rows
}

/** 各部位最近一次训练（手动记录 + 健康 App 的力量训练只知道“练过”） */
export function partHistory(log, today) {
  const out = {}
  for (const p of PARTS) {
    const e = log.find((x) => x.date <= today && (x.parts || []).includes(p))
    out[p] = e ? { date: e.date, days: daysBetween(e.date, today) } : null
  }
  return out
}

/** 每个动作最近一次的记录 */
export function lastLifts(log, beforeDate) {
  const m = new Map()
  for (const e of log) {
    if (beforeDate && e.date >= beforeDate) continue
    for (const it of e.items || []) {
      const name = (it.name || '').trim()
      if (name && !m.has(name)) m.set(name, { date: e.date, ...it })
    }
  }
  return m
}

/** '50 kg × 8 × 4组' */
export function liftText(it) {
  const parts = []
  if (it.weight !== '' && it.weight != null) parts.push(`${it.weight} kg`)
  if (it.reps) parts.push(/^[\d\s\-–~～,，、/]+$/.test(String(it.reps)) ? `${it.reps} 次` : String(it.reps))
  if (it.sets) parts.push(`${it.sets} 组`)
  return parts.join(' × ')
}

/** 健康 App 里的生日推算年龄（只作参考，可能填错） */
export function ageFromBirth(birth, today) {
  if (!birth || !/^\d{4}-\d{2}-\d{2}/.test(birth)) return null
  let a = +today.slice(0, 4) - +birth.slice(0, 4)
  if (today.slice(5) < birth.slice(5, 10)) a--
  return a
}
