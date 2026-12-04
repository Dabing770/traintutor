// 发给 DeepSeek 的提示词。只发摘要：最近几周的逐日数据和训练记录，不发原始导出文件。
import { addDays, daysBetween, weekday, hours } from './util.js'
import { healthSummary, recentDays, partHistory, lastLifts, liftText, workoutName, ageFromBirth, PARTS } from './metrics.js'

const PRINCIPLES = `训练原则：
1. 先判断恢复：睡眠明显不足（少于 6 小时）、HRV 比 30 天基线低 15% 以上、静息心率比基线高 5 次/分以上、或用户说很累，就降低强度或改成轻量训练；几项同时出现时建议休息，或只做低强度有氧和拉伸。健康数据如果是好几天前的，就不能用来判断今天的恢复，以用户今天填写的状态为准，并在理由里说明。
2. 同一肌群两次大强度训练至少间隔 48 小时；用户说酸痛的部位今天不练或只做很轻的活动。
3. 按目标安排：减脂以力量训练保住肌肉为主，配合有氧和日常步数；增肌注重训练容量和渐进超负荷；提高力量以复合动作、较大重量、较少次数为主；提高体能以有氧和间歇为主。
4. 只用用户有的场地和器械；避开用户写的伤病和限制。
5. 有同一动作的历史记录时，参考上次的重量和次数安排今天的负荷（上次完成得好就小幅加重或加次数）；没有记录时用 RPE 或“能做 X 次的重量”来描述，不要编造具体公斤数。
6. 动作数量要和可用时间匹配，留出热身和放松时间。
7. 不做医疗诊断。用户如果提到胸痛、胸闷、心悸、头晕、气短等症状，建议今天停止训练并尽快就医。`

// ---------- 背景资料 ----------

function profileText(settings, health, today) {
  const p = settings.profile
  const lines = []
  lines.push(`目标：${p.goal || '未填'}`)
  lines.push(`训练经验：${p.level || '未填'}`)
  lines.push(`每周想练：${p.daysPerWeek || '未填'} 天，每次约 ${p.minutes || '未填'} 分钟`)
  lines.push(`场地：${p.place || '未填'}${p.equipment ? `；器械：${p.equipment}` : ''}`)
  let age = p.age ? `${p.age} 岁` : ''
  if (!age && health && health.meta.birthDate) {
    const a = ageFromBirth(health.meta.birthDate, today)
    if (a) age = `约 ${a} 岁（按健康 App 里的生日推算）`
  }
  if (age) lines.push(`年龄：${age}`)
  if (p.sex) lines.push(`性别：${p.sex}`)
  const h = p.height || (health && health.latest.height ? `${health.latest.height.v}` : '')
  if (h) lines.push(`身高：${h} cm`)
  if (p.weight) lines.push(`体重：${p.weight} kg`)
  else if (health && health.latest.weight) lines.push(`体重：${health.latest.weight.v} kg（健康 App，${health.latest.weight.date}）`)
  if (health && health.latest.bodyFat) lines.push(`体脂率：${health.latest.bodyFat.v}%（${health.latest.bodyFat.date}）`)
  if (health && health.latest.vo2max) lines.push(`最大摄氧量 VO₂max：${health.latest.vo2max.v}（${health.latest.vo2max.date}）`)
  if (p.limits) lines.push(`伤病或限制：${p.limits}`)
  if (p.notes) lines.push(`其他说明：${p.notes}`)
  return lines.join('\n')
}

function healthText(health, today) {
  if (!health) return '没有导入健康数据。'
  const s = healthSummary(health, today)
  const lines = []
  lines.push(`数据截至 ${s.end}（距今天 ${s.age} 天${s.stale ? '，较旧：不能代表今天的身体状态' : ''}）。`)
  const f = (v, d = 0) => (v == null ? '—' : v.toFixed(d))
  lines.push(`30 天基线：HRV 均值 ${f(s.hrv.base)} ms，静息心率均值 ${f(s.rhr.base)} 次/分；最后 3 天：HRV ${f(s.hrv.recent3)} ms，静息心率 ${f(s.rhr.recent3)} 次/分。`)
  lines.push('最近 14 天（日期 | 主睡眠 时长/深睡/REM/入睡-醒来 | 小睡 | HRV ms | 静息心率 | 步数 | 活动千卡 | 运动）：')
  for (const r of recentDays(health, 14)) {
    const sl = r.sleep || {}
    const sleep = sl.asleep != null ? `${hours(sl.asleep)}/${hours(sl.deep)}/${hours(sl.rem)}/${sl.bed || '?'}-${sl.wake || '?'}` : (sl.inBed ? `卧床${hours(sl.inBed)}` : '—')
    const ws = r.workouts.map((w) => `${workoutName(w.type)}${w.min ?? '?'}分${w.avgHR ? `均心率${w.avgHR}` : ''}`).join('、') || '—'
    lines.push(`${r.date}${weekday(r.date)} | ${sleep} | ${sl.nap ? hours(sl.nap) : '—'} | ${r.hrv ?? '—'} | ${r.rhr ?? '—'} | ${r.steps ?? '—'} | ${r.active ?? '—'} | ${ws}`)
  }
  const older = health.workouts.filter((w) => w.start.slice(0, 10) < addDays(s.end, -13) && w.start.slice(0, 10) >= addDays(s.end, -45))
  if (older.length) {
    lines.push(`更早的运动（${addDays(s.end, -45)} 至 ${addDays(s.end, -14)}）：` + older.map((w) => `${w.start.slice(5, 10)} ${workoutName(w.type)}${w.min ?? '?'}分`).join('；'))
  }
  return lines.join('\n')
}

function logText(log, today) {
  const recent = log.filter((e) => e.date <= today && daysBetween(e.date, today) <= 28)
  const lines = []
  if (!recent.length) lines.push('最近 4 周没有手动训练记录。')
  for (const e of recent) {
    const items = (e.items || []).filter((i) => i.name).map((i) => `${i.name} ${liftText(i)}`.trim()).join('；')
    const meta = [e.minutes ? `${e.minutes}分钟` : '', e.feel ? `感觉${e.feel}` : ''].filter(Boolean).join('，')
    lines.push(`- ${e.date}${weekday(e.date)}（${daysBetween(e.date, today)} 天前）${(e.parts || []).join('、') || '部位未填'}${meta ? `，${meta}` : ''}：${items || '没记动作'}${e.note ? `（备注：${e.note}）` : ''}`)
  }
  const ph = partHistory(log, today)
  lines.push('各部位上次训练：' + PARTS.map((p) => `${p} ${ph[p] ? `${ph[p].days} 天前` : '无记录'}`).join('，'))
  const lifts = lastLifts(log, null)
  const older = [...lifts.entries()].filter(([, v]) => daysBetween(v.date, today) > 28).slice(0, 15)
  if (older.length) lines.push('更早的动作记录（最近一次）：' + older.map(([n, v]) => `${n} ${liftText(v)}（${v.date}）`).join('；'))
  return lines.join('\n')
}

function stateText(st) {
  if (!st) return '用户没有填写。'
  const lines = []
  if (st.energy) lines.push(`精神状态：${st.energy}`)
  lines.push(`酸痛部位：${st.sore && st.sore.length ? st.sore.join('、') : '没有'}`)
  if (st.minutes) lines.push(`今天可用时间：${st.minutes} 分钟`)
  if (st.place) lines.push(`今天的场地：${st.place}`)
  if (st.note) lines.push(`补充：${st.note}`)
  return lines.join('\n')
}

function planDayText(plan, today) {
  if (!plan || !Array.isArray(plan.days)) return ''
  const d = plan.days.find((x) => x.date === today)
  if (!d) return ''
  const ex = (d.exercises || []).map((e) => `${e.name} ${e.sets || ''}×${e.reps || ''}`).join('；')
  return `\n【一周计划里今天的安排】${d.type || ''}：${d.focus || ''}${d.minutes ? `，${d.minutes} 分钟` : ''}${ex ? `。动作：${ex}` : ''}${d.cardio ? `。有氧：${d.cardio}` : ''}`
}

// ---------- 今日建议 ----------

export function todayMessages({ settings, health, log, plan, state, today }) {
  const system = `你是一名专业、谨慎的私人力量与体能教练。用户会给你：个人情况、今天的状态、苹果健康数据摘要和最近的训练记录。请给出今天的训练建议，全部用简体中文。

${PRINCIPLES}
8. 如果给了一周计划里今天的安排，尽量照计划执行，按今天的状态做必要的调整，并说明调整的原因。

输出格式：只输出一个 json 对象，不要任何其他文字或代码块标记。示例：
{"verdict":"训练","title":"下肢 + 核心，中等强度","parts":["腿","臀","核心"],"reason":"为什么这样安排，引用具体数据（80字以内）","minutes":60,"warmup":"热身做什么（40字以内）","exercises":[{"name":"杠铃深蹲","sets":4,"reps":"6-8","load":"50 kg（上次 47.5 kg × 8）","rest":"2 分钟","tip":"动作要点（20字以内）"}],"cardio":"有氧安排，没有就写空字符串","cooldown":"放松拉伸（30字以内）","notes":["其他提醒，每条30字以内，最多3条"]}
verdict 只能是 "训练"、"轻量"、"休息" 之一；parts 从 ${PARTS.map((p) => `"${p}"`).join('、')} 中选；休息日 exercises 可以为空数组；exercises 一般 4—7 个。`

  const user = `今天是 ${today}（${weekday(today)}）。

【个人情况】
${profileText(settings, health, today)}

【今天的状态】
${stateText(state)}

【苹果健康数据】
${healthText(health, today)}

【训练记录（手动记录）】
${logText(log, today)}${planDayText(plan, today)}

请给出今天的训练建议，只输出 json。`
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}

// ---------- 一周计划 ----------

export function planMessages({ settings, health, log, today, extra }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i))
  const system = `你是一名专业、谨慎的私人力量与体能教练。用户会给你：个人情况、苹果健康数据摘要和最近的训练记录。请为用户安排从今天开始的 7 天训练计划，全部用简体中文。

${PRINCIPLES}
8. 训练天数按用户“每周想练”的天数安排，其余为休息或轻量活动（散步、拉伸）；同一部位的大强度训练间隔 48 小时以上；考虑最近已经练过的部位和恢复情况来排第一、二天。
9. 每个训练日 4—6 个动作，写清组数和次数；有历史记录的动作给出建议重量。

输出格式：只输出一个 json 对象，不要任何其他文字或代码块标记。示例：
{"summary":"这一周的整体思路（60字以内）","days":[{"date":"${days[0]}","type":"力量","focus":"上肢推：胸、肩、三头","parts":["胸","肩","手臂"],"minutes":60,"exercises":[{"name":"杠铃卧推","sets":4,"reps":"6-8","load":"40 kg"}],"cardio":"有氧安排，没有就写空字符串","note":"提醒（30字以内）"}],"notes":["整体提醒，每条30字以内，最多3条"]}
days 必须正好 7 项，日期依次是 ${days.join('、')}；type 只能是 "力量"、"有氧"、"轻量"、"休息" 之一；休息日 exercises 为空数组。`

  const user = `今天是 ${today}（${weekday(today)}）。

【个人情况】
${profileText(settings, health, today)}
${extra ? `\n【这周的特殊情况】\n${extra}\n` : ''}
【苹果健康数据】
${healthText(health, today)}

【训练记录（手动记录）】
${logText(log, today)}

请安排 ${days[0]} 到 ${days[6]} 的 7 天计划，只输出 json。`
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}
