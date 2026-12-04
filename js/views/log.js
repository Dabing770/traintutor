// 「记录」：手动记录每次训练，和健康 App 记录的运动放在一起看
import { esc, shortDate, uid, toast } from '../util.js'
import { getLog, saveLog, getHealth } from '../store.js'
import { PARTS, EXERCISES, ALL_EXERCISES, lastLifts, liftText, workoutName } from '../metrics.js'
import { chips, segmented, checked } from './common.js'

const emptyItem = () => ({ name: '', sets: '', reps: '', weight: '' })

export function render(root, ctx) {
  const log = getLog()
  const draft = ctx.logDraft
  ctx.logDraft = null
  let editing = draft ? { id: null, date: ctx.today, parts: [], items: [], minutes: '', feel: '适中', note: '', ...draft } : null
  if (editing && !editing.items.length) editing.items.push(emptyItem())

  const draw = () => {
    root.innerHTML = `
      <h2 class="page">训练记录</h2>
      ${editing ? formHtml(editing, ctx.today) : '<button class="primary wide" id="add">＋ 记录一次训练</button>'}
      ${listHtml(getLog(), getHealth())}
      <datalist id="exnames">${ALL_EXERCISES.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    `
    bind()
  }

  const bind = () => {
    const add = root.querySelector('#add')
    if (add) add.addEventListener('click', () => { editing = { id: null, date: ctx.today, parts: [], items: [emptyItem()], minutes: '', feel: '适中', note: '' }; draw() })

    for (const b of root.querySelectorAll('[data-edit]')) {
      b.addEventListener('click', () => {
        const e = getLog().find((x) => x.id === b.dataset.edit)
        if (!e) return
        editing = JSON.parse(JSON.stringify(e))
        if (!editing.items || !editing.items.length) editing.items = [emptyItem()]
        draw()
        window.scrollTo(0, 0)
      })
    }
    for (const b of root.querySelectorAll('[data-del]')) {
      b.addEventListener('click', () => {
        const e = getLog().find((x) => x.id === b.dataset.del)
        if (!e) return
        if (!confirm(`删除 ${e.date} 的这条训练记录？删除后不能恢复。`)) return
        saveLog(getLog().filter((x) => x.id !== e.id))
        toast('已删除')
        draw()
      })
    }

    const form = root.querySelector('#logform')
    if (!form) return
    const lifts = lastLifts(getLog(), null)
    const rows = form.querySelector('#rows')

    const syncFromForm = () => {
      editing.date = form.date.value
      editing.parts = checked(form, 'parts')
      editing.minutes = form.minutes.value
      editing.feel = (form.querySelector('input[name="feel"]:checked') || {}).value || ''
      editing.note = form.note.value
      editing.items = [...rows.querySelectorAll('.exrow')].map((r) => ({
        name: r.querySelector('[data-f="name"]').value.trim(),
        sets: r.querySelector('[data-f="sets"]').value.trim(),
        reps: r.querySelector('[data-f="reps"]').value.trim(),
        weight: r.querySelector('[data-f="weight"]').value.trim(),
      }))
    }
    const hint = (row) => {
      const name = row.querySelector('[data-f="name"]').value.trim()
      const h = row.querySelector('.hint')
      const last = lifts.get(name)
      h.textContent = last && last.date !== editing.date ? `上次 ${last.date.slice(5)}：${liftText(last)}` : ''
    }
    for (const r of rows.querySelectorAll('.exrow')) hint(r)
    rows.addEventListener('input', (e) => { const r = e.target.closest('.exrow'); if (r && e.target.dataset.f === 'name') hint(r) })
    rows.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]')
      if (!b) return
      syncFromForm()
      editing.items.splice(+b.dataset.remove, 1)
      if (!editing.items.length) editing.items.push(emptyItem())
      draw()
    })
    form.querySelector('#addrow').addEventListener('click', () => { syncFromForm(); editing.items.push(emptyItem()); draw(); root.querySelector('.exrow:last-child [data-f="name"]')?.focus() })
    // 选了部位后，给出这个部位的常用动作，点一下加进去
    form.querySelector('#suggest').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ex]')
      if (!b) return
      syncFromForm()
      const blank = editing.items.findIndex((i) => !i.name)
      if (blank >= 0) editing.items[blank].name = b.dataset.ex
      else editing.items.push({ ...emptyItem(), name: b.dataset.ex })
      draw()
    })
    form.addEventListener('change', (e) => { if (e.target.name === 'parts') { syncFromForm(); draw() } })
    form.querySelector('#cancel').addEventListener('click', () => { editing = null; draw() })
    form.addEventListener('submit', (ev) => {
      ev.preventDefault()
      syncFromForm()
      if (!editing.date) { toast('请填日期'); return }
      const items = editing.items.filter((i) => i.name)
      if (!editing.parts.length && !items.length) { toast('至少选一个部位或填一个动作'); return }
      const entry = { id: editing.id || uid(), date: editing.date, parts: editing.parts, items, minutes: editing.minutes ? +editing.minutes : '', feel: editing.feel, note: editing.note.trim() }
      const all = getLog().filter((x) => x.id !== entry.id)
      all.push(entry)
      if (!saveLog(all)) { toast('保存失败：浏览器存储空间不够'); return }
      editing = null
      toast('已保存')
      draw()
    })
  }

  draw()
}

function formHtml(e, today) {
  const sugg = [...new Set(e.parts.flatMap((p) => EXERCISES[p] || []))].filter((n) => !e.items.some((i) => i.name === n))
  return `<form class="card" id="logform">
    <h3>${e.id ? '编辑训练记录' : '记录一次训练'}</h3>
    <div class="row2">
      <label class="field"><span class="lbl">日期</span><input type="date" name="date" max="${today}" value="${esc(e.date)}" required></label>
      <label class="field"><span class="lbl">时长（分钟）</span><input type="number" name="minutes" min="0" max="600" step="5" value="${esc(e.minutes)}"></label>
    </div>
    <div class="field"><span class="lbl">练了哪些部位</span>${chips('parts', PARTS, e.parts)}</div>
    <div class="field"><span class="lbl">动作 <small>组数 · 每组次数 · 重量 kg</small></span>
      <div id="rows">${e.items.map((it, i) => `
        <div class="exrow">
          <input data-f="name" list="exnames" placeholder="动作名称" value="${esc(it.name)}">
          <input data-f="sets" inputmode="numeric" placeholder="组" value="${esc(it.sets)}">
          <input data-f="reps" placeholder="次" value="${esc(it.reps)}">
          <input data-f="weight" inputmode="decimal" placeholder="kg" value="${esc(it.weight)}">
          <button type="button" class="icon" data-remove="${i}" aria-label="删除这个动作">✕</button>
          <div class="hint"></div>
        </div>`).join('')}
      </div>
      <button type="button" class="ghost small-btn" id="addrow">＋ 添加动作</button>
      <div id="suggest" class="suggest">${sugg.length ? `<span class="muted small">常用：</span>${sugg.slice(0, 10).map((n) => `<button type="button" class="pill" data-ex="${esc(n)}">${esc(n)}</button>`).join('')}` : ''}</div>
    </div>
    <div class="field"><span class="lbl">感觉</span>${segmented('feel', ['轻松', '适中', '很累'], e.feel)}</div>
    <label class="field"><span class="lbl">备注（可选）</span><input type="text" name="note" maxlength="300" placeholder="比如：卧推最后一组没做完、左肩有点紧" value="${esc(e.note || '')}"></label>
    <div class="actions"><button type="submit" class="primary">保存</button><button type="button" class="ghost" id="cancel">取消</button></div>
  </form>`
}

function listHtml(log, health) {
  const entries = log.map((e) => ({ kind: 'log', date: e.date, e }))
  const hw = health ? health.workouts.map((w) => ({ kind: 'hk', date: w.start.slice(0, 10), w })) : []
  const all = entries.concat(hw).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.kind === 'log' ? -1 : 1))
  if (!all.length) return '<p class="muted center">还没有记录。练完后点上面的按钮记一下，AI 才知道你练过哪里。</p>'
  const out = []
  let last = null
  for (const x of all.slice(0, 120)) {
    if (x.date !== last) { out.push(`<div class="daylabel">${shortDate(x.date)}</div>`); last = x.date }
    if (x.kind === 'log') {
      const e = x.e
      const meta = [e.minutes ? `${e.minutes} 分钟` : '', e.feel || ''].filter(Boolean).join(' · ')
      out.push(`<div class="card entry">
        <div class="entry-head"><div class="tags">${(e.parts || []).map((p) => `<span class="tag">${esc(p)}</span>`).join('')}</div><span class="muted small">${esc(meta)}</span></div>
        ${(e.items || []).length ? `<ul class="lifts">${e.items.map((i) => `<li><span>${esc(i.name)}</span><span class="muted">${esc(liftText(i))}</span></li>`).join('')}</ul>` : ''}
        ${e.note ? `<p class="small muted">${esc(e.note)}</p>` : ''}
        <div class="entry-actions"><button class="link" data-edit="${esc(e.id)}">编辑</button><button class="link danger" data-del="${esc(e.id)}">删除</button></div>
      </div>`)
    } else {
      const w = x.w
      const bits = [w.min != null ? `${w.min} 分钟` : '', w.kcal ? `${w.kcal} 千卡` : '', w.km ? `${w.km} km` : '', w.avgHR ? `平均心率 ${w.avgHR}` : ''].filter(Boolean).join(' · ')
      out.push(`<div class="hk"><span class="hk-src">健康 App</span> ${esc(w.start.slice(11, 16))} ${esc(workoutName(w.type))} <span class="muted">${esc(bits)}</span></div>`)
    }
  }
  return `<div class="list">${out.join('')}</div>`
}
