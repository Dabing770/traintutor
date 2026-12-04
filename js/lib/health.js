// 解析苹果「健康」导出：边解压边读，只保留训练建议需要的最近几个月数据。
// 浏览器（Web Worker）和 Node 都能用：参数是 Blob/File。
import { Unzip, UnzipInflate } from '../../vendor/fflate.js'

const Q = 'HKQuantityTypeIdentifier'
const C = 'HKCategoryTypeIdentifier'

/** 一天内求和的指标：不同来源（手表、手机）分别求和后取最大的一个，避免重复计算 */
const SUM = {
  [Q + 'StepCount']: 'steps',
  [Q + 'ActiveEnergyBurned']: 'active',
  [Q + 'AppleExerciseTime']: 'exercise',
  [Q + 'DistanceWalkingRunning']: 'km',
}
/** 一天内取平均的指标 */
const AVG = {
  [Q + 'RestingHeartRate']: 'rhr',
  [Q + 'HeartRateVariabilitySDNN']: 'hrv',
  [Q + 'WalkingHeartRateAverage']: 'whr',
}
/** 只要最近一次的指标（不限时间范围） */
const LATEST = {
  [Q + 'BodyMass']: 'weight',
  [Q + 'Height']: 'height',
  [Q + 'BodyFatPercentage']: 'bodyFat',
  [Q + 'LeanBodyMass']: 'lean',
  [Q + 'VO2Max']: 'vo2max',
}
const SLEEP = C + 'SleepAnalysis'
const STAGE = {
  HKCategoryValueSleepAnalysisAsleepCore: 'core',
  HKCategoryValueSleepAnalysisAsleepDeep: 'deep',
  HKCategoryValueSleepAnalysisAsleepREM: 'rem',
  HKCategoryValueSleepAnalysisAsleepUnspecified: 'unspec',
  HKCategoryValueSleepAnalysisAsleep: 'unspec',
  HKCategoryValueSleepAnalysisAwake: 'awake',
  HKCategoryValueSleepAnalysisInBed: 'inBed',
}

// ---------- 单位换算 ----------
function toKg(v, u) { return u === 'lb' ? v * 0.45359237 : u === 'g' ? v / 1000 : v }
function toCm(v, u) { return u === 'm' ? v * 100 : u === 'in' ? v * 2.54 : u === 'ft' ? v * 30.48 : v }
function toKcal(v, u) { return u === 'kJ' ? v / 4.184 : v }
function toKm(v, u) { return u === 'mi' ? v * 1.609344 : u === 'm' ? v / 1000 : v }
function normalize(metric, v, u) {
  switch (metric) {
    case 'weight': case 'lean': return toKg(v, u)
    case 'height': return toCm(v, u)
    case 'bodyFat': return u === '%' && v <= 1 ? v * 100 : v
    case 'active': return toKcal(v, u)
    case 'km': return toKm(v, u)
    default: return v
  }
}

// ---------- 时间 ----------
/** "2026-11-19 07:30:00 +0200" 的钟面时间当作 UTC 毫秒，便于按当地日期计算 */
function wallMs(s) {
  return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16), +s.slice(17, 19))
}
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10)
const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16)
const round = (v, d = 0) => { const k = 10 ** d; return Math.round(v * k) / k }

function attr(tag, name) {
  const key = ' ' + name + '="'
  const i = tag.indexOf(key)
  if (i < 0) return undefined
  const s = i + key.length
  const e = tag.indexOf('"', s)
  return e < 0 ? undefined : tag.slice(s, e)
}
function decode(s) {
  if (!s || s.indexOf('&') < 0) return s
  return s.replace(/&(amp|apos|quot|lt|gt|#\d+|#x[0-9a-f]+);/gi, (_, e) => {
    switch (e) {
      case 'amp': return '&'
      case 'apos': return "'"
      case 'quot': return '"'
      case 'lt': return '<'
      case 'gt': return '>'
    }
    return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  })
}

export class HealthAggregator {
  constructor(windowDays = 90, now = new Date()) {
    this.windowDays = windowDays
    this.now = now
    this.cutoff = null // 'YYYY-MM-DD'，读到 ExportDate 后确定
    this.buf = ''
    this.records = 0
    this.exportDate = null
    this.me = {}
    this.sum = new Map() // metric -> day -> src -> total
    this.avg = new Map() // metric -> day -> [sum, n]
    this.latest = {} // metric -> {v, date}
    this.sleep = new Map() // night -> src -> stats
    this.workouts = []
    this.open = null
  }

  setCutoff(fromDay) {
    const base = fromDay ? Date.UTC(+fromDay.slice(0, 4), +fromDay.slice(5, 7) - 1, +fromDay.slice(8, 10)) : Date.UTC(this.now.getFullYear(), this.now.getMonth(), this.now.getDate())
    this.cutoff = dayOf(base - this.windowDays * 86400000)
  }

  /** 喂入一段已解码的文本（可以在任意位置断开） */
  feed(text) {
    const buf = this.buf + text
    let pos = 0
    for (;;) {
      const lt = buf.indexOf('<', pos)
      if (lt < 0) { pos = buf.length; break }
      const gt = buf.indexOf('>', lt + 1)
      if (gt < 0) { pos = lt; break }
      this.tag(buf, lt, gt)
      pos = gt + 1
    }
    this.buf = buf.slice(pos)
  }

  tag(buf, lt, gt) {
    const c = buf.charCodeAt(lt + 1)
    if (c === 82) { // R
      if (buf.startsWith('Record ', lt + 1)) this.record(buf.slice(lt, gt + 1))
    } else if (c === 87) { // W
      if (buf.startsWith('WorkoutStatistics ', lt + 1)) this.workoutStat(buf.slice(lt, gt + 1))
      else if (buf.startsWith('Workout ', lt + 1)) this.workoutStart(buf.slice(lt, gt + 1))
    } else if (c === 47) { // /
      if (buf.startsWith('/Workout>', lt + 1)) this.workoutEnd()
    } else if (c === 69) { // E
      if (buf.startsWith('ExportDate ', lt + 1)) {
        this.exportDate = attr(buf.slice(lt, gt + 1), 'value') || null
        if (this.exportDate) this.setCutoff(this.exportDate.slice(0, 10))
      }
    } else if (c === 77) { // M
      if (buf.startsWith('Me ', lt + 1)) {
        const t = buf.slice(lt, gt + 1)
        this.me = {
          birthDate: attr(t, 'HKCharacteristicTypeIdentifierDateOfBirth') || null,
          sex: attr(t, 'HKCharacteristicTypeIdentifierBiologicalSex') || null,
        }
      }
    }
  }

  record(t) {
    this.records++
    const type = attr(t, 'type')
    if (!type) return
    const latestKey = LATEST[type]
    const sumKey = SUM[type]
    const avgKey = AVG[type]
    if (!latestKey && !sumKey && !avgKey && type !== SLEEP) return
    const start = attr(t, 'startDate')
    if (!start) return
    if (!this.cutoff) this.setCutoff(null)

    if (latestKey) {
      const v = +attr(t, 'value')
      if (!Number.isFinite(v)) return
      const prev = this.latest[latestKey]
      if (!prev || start > prev.at) this.latest[latestKey] = { v: normalize(latestKey, v, attr(t, 'unit')), at: start }
      return
    }
    if (type === SLEEP) {
      const end = attr(t, 'endDate')
      if (!end || end.slice(0, 10) < this.cutoff) return
      this.sleepRecord(start, end, attr(t, 'value'), decode(attr(t, 'sourceName')) || '?')
      return
    }
    const day = start.slice(0, 10)
    if (day < this.cutoff) return
    const v = +attr(t, 'value')
    if (!Number.isFinite(v)) return
    if (sumKey) {
      let byDay = this.sum.get(sumKey)
      if (!byDay) this.sum.set(sumKey, (byDay = new Map()))
      let bySrc = byDay.get(day)
      if (!bySrc) byDay.set(day, (bySrc = new Map()))
      const src = decode(attr(t, 'sourceName')) || '?'
      bySrc.set(src, (bySrc.get(src) || 0) + normalize(sumKey, v, attr(t, 'unit')))
    } else if (avgKey) {
      let byDay = this.avg.get(avgKey)
      if (!byDay) this.avg.set(avgKey, (byDay = new Map()))
      const a = byDay.get(day)
      if (a) { a[0] += v; a[1]++ } else byDay.set(day, [v, 1])
    }
  }

  sleepRecord(start, end, value, src) {
    const stage = STAGE[value]
    if (!stage) return
    const s = wallMs(start)
    const e = wallMs(end)
    if (!(e > s)) return
    // 晚上 18 点以后结束的片段算到第二天早上那一晚
    const night = dayOf(e + 6 * 3600000)
    if (night < this.cutoff) return
    let bySrc = this.sleep.get(night)
    if (!bySrc) this.sleep.set(night, (bySrc = new Map()))
    let segs = bySrc.get(src)
    if (!segs) bySrc.set(src, (segs = []))
    segs.push([s, e, stage])
  }

  workoutStart(t) {
    const start = attr(t, 'startDate')
    const end = attr(t, 'endDate')
    if (!start) return
    if (!this.cutoff) this.setCutoff(null)
    const keep = start.slice(0, 10) >= this.cutoff
    let min = +attr(t, 'duration')
    const du = attr(t, 'durationUnit')
    if (du === 's') min /= 60
    else if (du === 'hr' || du === 'h') min *= 60
    if (!Number.isFinite(min) && end) min = (wallMs(end) - wallMs(start)) / 60000
    const w = keep ? {
      type: (attr(t, 'workoutActivityType') || '').replace('HKWorkoutActivityType', '') || 'Other',
      start: start.slice(0, 16),
      min: Number.isFinite(min) ? min : null,
      kcal: null,
      km: null,
      avgHR: null,
      maxHR: null,
      src: decode(attr(t, 'sourceName')) || '?',
    } : null
    if (w) {
      const e = +attr(t, 'totalEnergyBurned')
      if (Number.isFinite(e) && e > 0) w.kcal = toKcal(e, attr(t, 'totalEnergyBurnedUnit'))
      const d = +attr(t, 'totalDistance')
      if (Number.isFinite(d) && d > 0) w.km = toKm(d, attr(t, 'totalDistanceUnit'))
    }
    if (t.endsWith('/>')) { if (w) this.workouts.push(w); this.open = null }
    else this.open = w || false
  }

  workoutStat(t) {
    const w = this.open
    if (!w) return
    const type = attr(t, 'type') || ''
    if (type === Q + 'ActiveEnergyBurned') {
      const v = +attr(t, 'sum')
      if (Number.isFinite(v) && v > 0) w.kcal = toKcal(v, attr(t, 'unit'))
    } else if (type === Q + 'HeartRate') {
      const a = +attr(t, 'average')
      const m = +attr(t, 'maximum')
      if (Number.isFinite(a)) w.avgHR = a
      if (Number.isFinite(m)) w.maxHR = m
    } else if (type.startsWith(Q + 'Distance')) {
      const v = +attr(t, 'sum')
      if (Number.isFinite(v) && v > 0 && w.km == null) w.km = toKm(v, attr(t, 'unit'))
    }
  }

  workoutEnd() {
    if (this.open) this.workouts.push(this.open)
    this.open = null
  }

  finish(fileName) {
    const days = {}
    const touch = (d) => days[d] || (days[d] = {})
    for (const [metric, byDay] of this.sum) {
      for (const [day, bySrc] of byDay) {
        let best = 0
        for (const v of bySrc.values()) if (v > best) best = v
        touch(day)[metric] = round(best, metric === 'km' ? 1 : 0)
      }
    }
    for (const [metric, byDay] of this.avg) {
      for (const [day, [s, n]] of byDay) touch(day)[metric] = round(s / n, 1)
    }

    const sleep = {}
    for (const [night, bySrc] of this.sleep) {
      const s = summarizeNight(bySrc)
      if (s) sleep[night] = s
    }

    // 同一次运动被多个 App 记录时只留一条（同类型、开始时间相差 5 分钟以内）
    const ws = this.workouts.slice().sort((a, b) => (a.start < b.start ? -1 : 1))
    const workouts = []
    for (const w of ws) {
      const prev = workouts.find((p) => p.type === w.type && Math.abs(wallMs(p.start + ':00') - wallMs(w.start + ':00')) <= 300000)
      if (prev) {
        for (const k of ['kcal', 'km', 'avgHR', 'maxHR']) if (prev[k] == null && w[k] != null) prev[k] = w[k]
        if ((w.min || 0) > (prev.min || 0)) prev.min = w.min
        continue
      }
      workouts.push(w)
    }
    for (const w of workouts) {
      w.min = w.min == null ? null : Math.round(w.min)
      w.kcal = w.kcal == null ? null : Math.round(w.kcal)
      w.km = w.km == null ? null : round(w.km, 2)
      w.avgHR = w.avgHR == null ? null : Math.round(w.avgHR)
      w.maxHR = w.maxHR == null ? null : Math.round(w.maxHR)
    }

    const latest = {}
    for (const [k, { v, at }] of Object.entries(this.latest)) latest[k] = { v: round(v, 1), date: at.slice(0, 10) }

    const allDays = Object.keys(days).concat(Object.keys(sleep), workouts.map((w) => w.start.slice(0, 10))).sort()
    return {
      meta: {
        fileName: fileName || null,
        exportDate: this.exportDate ? this.exportDate.slice(0, 16) : null,
        importedAt: new Date().toISOString(),
        records: this.records,
        windowDays: this.windowDays,
        from: allDays[0] || null,
        to: allDays[allDays.length - 1] || null,
        birthDate: this.me.birthDate || null,
        sex: this.me.sex || null,
      },
      days,
      sleep,
      workouts,
      latest,
    }
  }
}

const ASLEEP_STAGES = new Set(['core', 'deep', 'rem', 'unspec'])
const minutes = (segs, stage) => segs.reduce((m, [s, e, st]) => (st === stage ? m + (e - s) / 60000 : m), 0)

/**
 * 一晚有多个来源（手表、AutoSleep 等）时：优先用有睡眠阶段（核心/深睡/REM）的来源，
 * 其次用“睡着”时间最长的。相隔不到 1 小时的睡眠片段连成一段，最长的一段是夜间主睡眠，其余算小睡。
 */
export function summarizeNight(bySrc) {
  let best = null
  let bestScore = -1
  for (const segs of bySrc.values()) {
    const staged = segs.some(([, , st]) => st === 'core' || st === 'deep' || st === 'rem')
    const asleep = segs.reduce((m, [s, e, st]) => (ASLEEP_STAGES.has(st) ? m + (e - s) : m), 0)
    const score = (staged ? 1e12 : 0) + (asleep > 0 ? asleep : minutes(segs, 'inBed') / 1000)
    if (score > bestScore) { bestScore = score; best = segs }
  }
  const asleepSegs = best.filter(([, , st]) => ASLEEP_STAGES.has(st)).sort((a, b) => a[0] - b[0])
  if (!asleepSegs.length) {
    const inBed = minutes(best, 'inBed')
    return inBed > 0 ? { asleep: null, deep: null, rem: null, awake: null, nap: null, inBed: Math.round(inBed), bed: null, wake: null } : null
  }
  const blocks = []
  for (const seg of asleepSegs) {
    const b = blocks[blocks.length - 1]
    if (b && seg[0] - b.end <= 3600000) { b.end = Math.max(b.end, seg[1]); b.segs.push(seg) }
    else blocks.push({ start: seg[0], end: seg[1], segs: [seg] })
  }
  const asleepOf = (b) => b.segs.reduce((m, [s, e]) => m + (e - s) / 60000, 0)
  let main = blocks[0]
  for (const b of blocks) if (asleepOf(b) > asleepOf(main)) main = b
  const inMain = best.filter(([s, e]) => s < main.end && e > main.start)
  const total = blocks.reduce((m, b) => m + asleepOf(b), 0)
  const r = (v) => (v > 0 ? Math.round(v) : null)
  return {
    asleep: r(asleepOf(main)),
    deep: r(minutes(main.segs, 'deep')),
    rem: r(minutes(main.segs, 'rem')),
    awake: r(minutes(inMain, 'awake')),
    nap: r(total - asleepOf(main)),
    inBed: r(minutes(inMain, 'inBed')),
    bed: hhmm(main.start),
    wake: hhmm(main.end),
  }
}

/** 主导出文件是 export.xml（中文系统为“导出.xml”）；跳过 export_cda.xml 临床文档 */
const isMainXml = (name) => /\.xml$/i.test(name) && !/cda/i.test(name) && !/__MACOSX/.test(name)

/**
 * 解析导出的 zip（或解压出来的 xml）。
 * onProgress({ ratio, records }) 大约每 200 毫秒调用一次。
 */
export async function parseHealthExport(file, { windowDays = 90, onProgress, now } = {}) {
  const agg = new HealthAggregator(windowDays, now || new Date())
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  const zip = head[0] === 0x50 && head[1] === 0x4b // "PK"
  const decoder = new TextDecoder('utf-8')
  const onText = (bytes, final) => agg.feed(decoder.decode(bytes, { stream: !final }))
  let found = !zip
  let unzip = null
  if (zip) {
    unzip = new Unzip()
    unzip.register(UnzipInflate)
    unzip.onfile = (f) => {
      if (found || !isMainXml(f.name)) return
      found = true
      f.ondata = (err, chunk, final) => {
        if (err) throw err
        onText(chunk, final)
      }
      f.start()
    }
  }

  const total = file.size || 1
  let read = 0
  let last = 0
  const reader = file.stream().getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    read += value.length
    if (unzip) unzip.push(value)
    else onText(value, false)
    const t = Date.now()
    if (onProgress && t - last > 200) {
      last = t
      onProgress({ ratio: read / total, records: agg.records })
    }
  }
  if (unzip) unzip.push(new Uint8Array(0), true)
  else onText(new Uint8Array(0), true)

  if (!found) throw new Error('压缩包里没有找到 export.xml（导出.xml）。请确认上传的是“导出所有健康数据”得到的 zip 文件。')
  if (agg.records === 0) throw new Error('文件里没有找到健康记录。请确认这是苹果健康的导出文件。')
  if (onProgress) onProgress({ ratio: 1, records: agg.records })
  return agg.finish(file.name)
}
