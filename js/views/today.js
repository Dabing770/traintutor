// 「今日」：恢复情况 + 今天的状态 + AI 今日建议
import { esc, shortDate, fmtMin, relDays, toast } from '../util.js'
import { getSettings, getHealth, getLog, getPlan, getToday, saveToday } from '../store.js'
import { healthSummary, partHistory, PARTS } from '../metrics.js'
import { todayMessages } from '../prompt.js'
import { askToday } from '../ai.js'
import { badge, exercisesHtml, progressText, toLogItem, chips, segmented, checked } from './common.js'

let running = null // 正在进行的请求 {controller}

export function render(root, ctx) {
  const settings = getSettings()
  const health = getHealth()
  const log = getLog()
  const plan = getPlan()
  const t = getToday(ctx.today)
  const st = t.state || { energy: '一般', sore: [], minutes: settings.profile.minutes || 60, place: settings.profile.place || '健身房', note: '' }

  root.innerHTML = `
    <h2 class="page">今天 <small>${shortDate(ctx.today)}</small></h2>
    ${settings.apiKey ? '' : onboarding(health, log)}
    ${recoveryCard(health, ctx.today)}
    ${partsCard(log, ctx.today)}
    ${planToday(plan, ctx.today)}
    <form class="card" id="state">
      <h3>今天的状态</h3>
      <div class="field"><span class="lbl">精神</span>${segmented('energy', ['很好', '一般', '累'], st.energy)}</div>
      <div class="field"><span class="lbl">酸痛的部位</span>${chips('sore', PARTS.filter((p) => p !== '有氧' && p !== '全身'), st.sore || [])}</div>
      <div class="row2">
        <label class="field"><span class="lbl">可用时间（分钟）</span><input type="number" name="minutes" min="10" max="240" step="5" value="${esc(st.minutes)}"></label>
        <label class="field"><span class="lbl">场地</span>
          <select name="place">${['健身房', '家里', '户外', '徒手'].map((p) => `<option${p === st.place ? ' selected' : ''}>${p}</option>`).join('')}</select>
        </label>
      </div>
      <label class="field"><span class="lbl">补充（可选）</span><input type="text" name="note" maxlength="200" placeholder="比如：只想练上半身、昨晚没睡好、膝盖有点不舒服" value="${esc(st.note || '')}"></label>
      <div class="actions">
        <button type="submit" class="primary" id="go">${t.suggestion ? '重新生成今日建议' : '生成今日建议'}</button>
        <button type="button" class="ghost hidden" id="cancel">取消</button>
      </div>
      <p class="progress hidden" id="progress"></p>
      <p class="error hidden" id="error"></p>
    </form>
    <div id="suggestion">${t.suggestion ? suggestionCard(t.suggestion, t.at) : ''}</div>
    <p class="fineprint">建议由 AI 根据你的数据生成，仅供参考，不是医疗建议。训练中出现胸痛、胸闷、心悸、头晕时请立即停止并就医。</p>
  `

  const form = root.querySelector('#state')
  const readState = () => ({
    energy: (form.querySelector('input[name="energy"]:checked') || {}).value || '一般',
    sore: checked(form, 'sore'),
    minutes: +form.minutes.value || null,
    place: form.place.value,
    note: form.note.value.trim(),
  })
  // 状态改动就保存，下次打开还在
  form.addEventListener('change', () => saveToday({ ...getToday(ctx.today), date: ctx.today, state: readState() }))

  const go = form.querySelector('#go')
  const cancel = form.querySelector('#cancel')
  const prog = form.querySelector('#progress')
  const err = form.querySelector('#error')
  // 切到别的页面再回来时，接上还在进行的请求
  const attach = () => {
    go.disabled = true
    cancel.classList.remove('hidden')
    prog.classList.remove('hidden')
    prog.textContent = progressText(running.progress)
    running.show = (p) => { if (form.isConnected) prog.textContent = progressText(p) }
    cancel.onclick = () => running && running.controller.abort()
  }
  if (running) attach()

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    if (running) return
    const s = getSettings()
    if (!s.apiKey) { toast('请先在「设置」里填 DeepSeek 密钥'); ctx.go('settings'); return }
    const state = readState()
    const messages = todayMessages({ settings: s, health: getHealth(), log: getLog(), plan: getPlan(), state, today: ctx.today })
    err.classList.add('hidden')
    running = { controller: new AbortController(), progress: null, show: null }
    attach()
    const job = running
    try {
      const sug = await askToday(messages, s, (p) => { job.progress = p; job.show && job.show(p) }, job.controller.signal)
      saveToday({ date: ctx.today, state, suggestion: sug, at: new Date().toISOString() })
      running = null
      if (location.hash === '' || location.hash === '#today') {
        ctx.render()
        document.getElementById('suggestion')?.scrollIntoView({ behavior: 'smooth' })
      } else toast('今日建议已生成')
    } catch (e) {
      running = null
      const f = document.getElementById('state')
      if (!f) { if (e.code !== 'aborted') toast(e.message, 5000); return }
      f.querySelector('#go').disabled = false
      f.querySelector('#cancel').classList.add('hidden')
      f.querySelector('#progress').classList.add('hidden')
      const er = f.querySelector('#error')
      er.textContent = e.message
      er.classList.remove('hidden')
    }
  })

  const rec = root.querySelector('#record')
  if (rec) {
    rec.addEventListener('click', () => {
      const sug = getToday(ctx.today).suggestion
      ctx.go('log', {
        logDraft: {
          date: ctx.today,
          parts: (sug.parts || []).filter((p) => PARTS.includes(p)),
          items: (sug.exercises || []).map(toLogItem),
          minutes: sug.minutes || '',
        },
      })
    })
  }
  for (const a of root.querySelectorAll('[data-go]')) a.addEventListener('click', (e) => { e.preventDefault(); ctx.go(a.dataset.go) })
}

function onboarding(health, log) {
  return `<div class="card intro">
    <h3>开始使用</h3>
    <ol>
      <li>到 <a href="#settings" data-go="settings">设置</a> 填一次 DeepSeek 密钥，以后打开就能直接用。顺便填一下目标和每周想练几天。</li>
      <li>${health ? '健康数据已导入 ✓' : `按 <a href="#guide" data-go="guide">这个说明</a> 做一个 iPhone 快捷指令，点一下就同步睡眠和心率（也可以到 <a href="#data" data-go="data">数据</a> 导入导出文件）。`}</li>
      <li>${log.length ? '已有训练记录 ✓' : `每次练完在 <a href="#log" data-go="log">记录</a> 里记一下练了什么，建议会越来越准。`}</li>
    </ol>
  </div>`
}

function recoveryCard(health, today) {
  if (!health) {
    return `<div class="card muted-card"><h3>恢复情况</h3><p class="muted">还没有健康数据。<a href="#data" data-go="data">导入苹果健康数据</a>后，这里会显示睡眠、HRV 和静息心率。</p></div>`
  }
  const s = healthSummary(health, today)
  const n = s.lastNight
  const tile = (label, value, unit, sub, tone = '') => `<div class="tile ${tone}"><div class="tlabel">${label}</div><div class="tvalue">${value}${value !== '—' && unit ? `<span class="unit">${unit}</span>` : ''}</div><div class="tsub">${sub}</div></div>`
  const diff = (cur, base, unit, higherIsBad) => {
    if (cur == null || base == null) return ['', '']
    const d = cur - base
    const pct = base ? Math.round((d / base) * 100) : 0
    const bad = higherIsBad ? d >= 5 : pct <= -15
    const good = higherIsBad ? d <= -2 : pct >= 5
    const txt = higherIsBad ? `基线 ${Math.round(base)}，${d >= 0 ? '+' : ''}${Math.round(d)}` : `基线 ${Math.round(base)}，${pct >= 0 ? '+' : ''}${pct}%`
    return [txt + unit, bad ? 'warn' : good ? 'good' : '']
  }
  const hrvCur = s.hrv.recent3
  const rhrCur = s.rhr.recent3
  const [hrvSub, hrvTone] = diff(hrvCur, s.hrv.base, '', false)
  const [rhrSub, rhrTone] = diff(rhrCur, s.rhr.base, '', true)
  const sleepTone = n && n.asleep != null ? (n.asleep < 360 ? 'warn' : n.asleep >= 420 ? 'good' : '') : ''
  return `<div class="card">
    <h3>恢复情况 <small>${s.stale ? `<span class="warn-text">健康数据截至 ${s.end.slice(5)}，${s.age} 天前</span>` : `截至 ${s.end.slice(5)}`}</small></h3>
    <div class="tiles">
      ${tile(n ? `睡眠 ${n.date.slice(5)}` : '睡眠', n && n.asleep != null ? (n.asleep / 60).toFixed(1) : '—', '小时', n ? `${n.bed || '?'}—${n.wake || '?'}${n.deep ? `<br>深睡 ${fmtMin(n.deep)}` : ''}` : '', sleepTone)}
      ${tile('HRV 近 3 天', hrvCur != null ? String(Math.round(hrvCur)) : '—', 'ms', hrvSub, hrvTone)}
      ${tile('静息心率 近 3 天', rhrCur != null ? String(Math.round(rhrCur)) : '—', '次/分', rhrSub, rhrTone)}
    </div>
    ${s.stale ? `<p class="muted small">数据比较旧，AI 会以你下面填的今天状态为准。想更准就 <a href="#data" data-go="data">重新导入</a>。</p>` : ''}
  </div>`
}

function partsCard(log, today) {
  const ph = partHistory(log, today)
  const items = PARTS.filter((p) => p !== '全身').map((p) => {
    const v = ph[p]
    const cls = !v ? 'never' : v.days < 2 ? 'recent' : v.days >= 7 ? 'old' : ''
    return `<span class="part ${cls}"><b>${p}</b>${v ? relDays(v.days) : '无记录'}</span>`
  })
  return `<div class="card"><h3>各部位上次训练 <small><a href="#log" data-go="log">记录训练</a></small></h3><div class="parts">${items.join('')}</div></div>`
}

function planToday(plan, today) {
  if (!plan || !Array.isArray(plan.days)) return ''
  const d = plan.days.find((x) => x.date === today)
  if (!d) return ''
  return `<div class="card plan-today"><h3>计划里的今天 <small><a href="#plan" data-go="plan">一周计划</a></small></h3>
    <p>${badge(d.type || '')} <b>${esc(d.focus || '')}</b>${d.minutes ? ` · ${d.minutes} 分钟` : ''}</p></div>`
}

function suggestionCard(s, at) {
  const time = at ? new Date(at).toTimeString().slice(0, 5) : ''
  const block = (label, text) => (text ? `<div class="block"><span class="blabel">${label}</span><p>${esc(text)}</p></div>` : '')
  const notes = Array.isArray(s.notes) ? s.notes.filter(Boolean) : []
  return `<div class="card suggestion">
    <div class="sug-head">${badge(s.verdict)}<h3>${esc(s.title || '今日建议')}</h3></div>
    <p class="muted small">生成于 ${time}${s.minutes ? ` · 约 ${esc(s.minutes)} 分钟` : ''}${Array.isArray(s.parts) && s.parts.length ? ` · ${s.parts.map(esc).join('、')}` : ''}</p>
    ${s.reason ? `<p class="reason">${esc(s.reason)}</p>` : ''}
    ${block('热身', s.warmup)}
    ${Array.isArray(s.exercises) && s.exercises.length ? `<div class="block"><span class="blabel">训练</span>${exercisesHtml(s.exercises)}</div>` : ''}
    ${block('有氧', s.cardio)}
    ${block('放松', s.cooldown)}
    ${notes.length ? `<div class="block"><span class="blabel">注意</span><ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
    ${s.verdict !== '休息' && Array.isArray(s.exercises) && s.exercises.length ? '<div class="actions"><button class="secondary" id="record">练完了，按这个记录</button></div>' : ''}
  </div>`
}
