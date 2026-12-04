// 「计划」：AI 安排从今天起 7 天
import { esc, shortDate, toast } from '../util.js'
import { getSettings, getHealth, getLog, getPlan, savePlan } from '../store.js'
import { planMessages } from '../prompt.js'
import { askPlan } from '../ai.js'
import { badge, exercisesHtml, progressText, toLogItem } from './common.js'
import { PARTS } from '../metrics.js'

let running = null

export function render(root, ctx) {
  const settings = getSettings()
  const plan = getPlan()
  const p = settings.profile

  root.innerHTML = `
    <h2 class="page">一周计划</h2>
    <form class="card" id="planform">
      <p class="muted">按你的目标（${esc(p.goal || '未填')}）、每周 ${esc(p.daysPerWeek || '?')} 天 × ${esc(p.minutes || '?')} 分钟、最近的训练记录和恢复情况，安排从今天起的 7 天。<a href="#settings" data-go="settings">修改目标</a></p>
      <label class="field"><span class="lbl">这周的特殊情况（可选）</span><input type="text" name="extra" maxlength="200" placeholder="比如：周三、周四没空；周末想去爬山" value="${esc((plan && plan.extra) || '')}"></label>
      <div class="actions">
        <button type="submit" class="primary" id="go">${plan ? '重新安排一周' : '生成一周计划'}</button>
        <button type="button" class="ghost hidden" id="cancel">取消</button>
      </div>
      <p class="progress hidden" id="progress"></p>
      <p class="error hidden" id="error"></p>
    </form>
    <div id="planview">${plan ? planHtml(plan, ctx.today) : ''}</div>
  `

  const form = root.querySelector('#planform')
  const go = form.querySelector('#go')
  const cancel = form.querySelector('#cancel')
  const prog = form.querySelector('#progress')
  const err = form.querySelector('#error')
  const attach = () => {
    go.disabled = true
    cancel.classList.remove('hidden')
    prog.classList.remove('hidden')
    prog.textContent = progressText(running.progress)
    running.show = (pr) => { if (form.isConnected) prog.textContent = progressText(pr) }
    cancel.onclick = () => running && running.controller.abort()
  }
  if (running) attach()

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    if (running) return
    const s = getSettings()
    if (!s.apiKey) { toast('请先在「设置」里填 DeepSeek 密钥'); ctx.go('settings'); return }
    const extra = form.extra.value.trim()
    const messages = planMessages({ settings: s, health: getHealth(), log: getLog(), today: ctx.today, extra })
    err.classList.add('hidden')
    running = { controller: new AbortController(), progress: null, show: null }
    attach()
    const job = running
    try {
      const res = await askPlan(messages, s, (pr) => { job.progress = pr; job.show && job.show(pr) }, job.controller.signal)
      savePlan({ ...res, start: ctx.today, extra, at: new Date().toISOString() })
      running = null
      if (location.hash === '#plan') ctx.render()
      else toast('一周计划已生成')
    } catch (e) {
      running = null
      const f = document.getElementById('planform')
      if (!f) { if (e.code !== 'aborted') toast(e.message, 5000); return }
      f.querySelector('#go').disabled = false
      f.querySelector('#cancel').classList.add('hidden')
      f.querySelector('#progress').classList.add('hidden')
      const er = f.querySelector('#error')
      er.textContent = e.message
      er.classList.remove('hidden')
    }
  })

  for (const b of root.querySelectorAll('[data-record]')) {
    b.addEventListener('click', () => {
      const d = getPlan().days[+b.dataset.record]
      ctx.go('log', {
        logDraft: {
          date: d.date <= ctx.today ? d.date : ctx.today,
          parts: (d.parts || []).filter((x) => PARTS.includes(x)),
          items: (d.exercises || []).map(toLogItem),
          minutes: d.minutes || '',
        },
      })
    })
  }
  for (const a of root.querySelectorAll('[data-go]')) a.addEventListener('click', (e) => { e.preventDefault(); ctx.go(a.dataset.go) })
}

function planHtml(plan, today) {
  const notes = Array.isArray(plan.notes) ? plan.notes.filter(Boolean) : []
  const days = (plan.days || []).map((d, i) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : null
    const cls = date === today ? 'today' : date && date < today ? 'past' : ''
    const hasEx = Array.isArray(d.exercises) && d.exercises.length
    return `<div class="card day ${cls}">
      <div class="day-head">
        <span class="day-date">${date ? shortDate(date) : `第 ${i + 1} 天`}${date === today ? ' · 今天' : ''}</span>
        ${badge(d.type || '')}
      </div>
      <h3>${esc(d.focus || '')}${d.minutes && d.type !== '休息' ? ` <small>${esc(d.minutes)} 分钟</small>` : ''}</h3>
      ${hasEx ? exercisesHtml(d.exercises) : ''}
      ${d.cardio ? `<p class="small"><b>有氧：</b>${esc(d.cardio)}</p>` : ''}
      ${d.note ? `<p class="small muted">${esc(d.note)}</p>` : ''}
      ${hasEx && date && date <= today ? `<div class="actions"><button class="secondary" data-record="${i}">练完了，按这个记录</button></div>` : ''}
    </div>`
  })
  const at = plan.at ? new Date(plan.at) : null
  return `
    ${plan.summary ? `<div class="card"><h3>这周的思路</h3><p>${esc(plan.summary)}</p>${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}<p class="muted small">${at ? `生成于 ${at.getMonth() + 1}-${at.getDate()} ${at.toTimeString().slice(0, 5)}` : ''}。每天的具体强度以「今日」页的建议为准，它会按当天状态调整。</p></div>` : ''}
    ${days.join('')}
  `
}
