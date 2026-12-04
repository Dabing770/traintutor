// 「数据」：导入苹果健康导出，查看最近的数据
import { esc, shortDate, fmtMin, toast } from '../util.js'
import { getHealth, saveHealth } from '../store.js'
import { recentDays, workoutName, healthSummary } from '../metrics.js'
import { importShortcutText } from '../sync.js'
import { keepNewer } from '../lib/shortcut.js'

let worker = null

export function render(root, ctx) {
  const h = getHealth()
  const synced = h && h.meta.syncedAt ? new Date(h.meta.syncedAt) : null
  root.innerHTML = `
    <h2 class="page">健康数据</h2>
    <div class="card ${ctx.pasteMode ? 'intro' : ''}" id="sc">
      <h3>用快捷指令同步 <small>推荐</small></h3>
      <p class="muted small">做一个 iPhone「快捷指令」，点一下就把最近的睡眠、HRV、静息心率和体重直接送到这里，不用导出文件。</p>
      ${synced ? `<p class="small">上次同步：<b>${synced.getMonth() + 1}-${synced.getDate()} ${synced.toTimeString().slice(0, 5)}</b></p>` : ''}
      <div class="actions">
        <a class="button secondary" href="#guide" data-go="guide">怎么设置快捷指令</a>
        <button type="button" class="${ctx.pasteMode ? 'primary' : 'ghost'}" id="paste">从剪贴板导入</button>
      </div>
      <details class="manual">
        <summary class="small muted">手动粘贴</summary>
        <textarea id="pastebox" rows="4" placeholder="把快捷指令生成的文字粘贴到这里"></textarea>
        <button type="button" class="ghost small-btn" id="pastego">导入粘贴的文字</button>
      </details>
      <p class="error hidden" id="scerror"></p>
    </div>
    <div class="card">
      <h3>${h ? '导入完整导出文件' : '导入苹果健康导出文件'}</h3>
      <p class="muted small">快捷指令读不到运动记录、步数。偶尔导入一次完整导出，可以补上这些。</p>
      <ol class="steps">
        <li>iPhone 打开「健康」App → 右上角头像 → <b>导出所有健康数据</b>。</li>
        <li>等它打包好（可能要几分钟），选「存储到文件」。</li>
        <li>在这里选择那个 <b>导出.zip</b>（或 export.zip）。</li>
      </ol>
      <label class="drop" id="drop">
        <input type="file" id="file" accept=".zip,.xml,application/zip,text/xml">
        <span>点这里选择文件，或把文件拖进来</span>
      </label>
      <div class="bar hidden" id="bar"><div></div></div>
      <p class="progress hidden" id="progress"></p>
      <p class="error hidden" id="error"></p>
      <p class="muted small">文件只在你自己的浏览器里解析，不会上传。只保留最近 90 天的睡眠、HRV、静息心率、步数、运动和最新的身高体重。生成建议时，只把这些数据的文字摘要发给 DeepSeek。</p>
    </div>
    ${h ? summaryHtml(h, ctx.today) : ''}
  `

  const input = root.querySelector('#file')
  const drop = root.querySelector('#drop')
  input.addEventListener('change', () => { if (input.files[0]) run(input.files[0], root, ctx) })
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over') })
  drop.addEventListener('dragleave', () => drop.classList.remove('over'))
  drop.addEventListener('drop', (e) => {
    e.preventDefault()
    drop.classList.remove('over')
    const f = e.dataTransfer.files[0]
    if (f) run(f, root, ctx)
  })
  // ---- 快捷指令 ----
  const scErr = root.querySelector('#scerror')
  const doImport = (text) => {
    scErr.classList.add('hidden')
    try {
      toast(importShortcutText(text), 3500)
      ctx.render()
    } catch (e) {
      scErr.textContent = e.message
      scErr.classList.remove('hidden')
    }
  }
  root.querySelector('#paste').addEventListener('click', async () => {
    let text = ''
    try {
      text = await navigator.clipboard.readText()
    } catch (e) {
      scErr.textContent = '浏览器不让读取剪贴板。请展开下面的「手动粘贴」，长按输入框粘贴。'
      scErr.classList.remove('hidden')
      root.querySelector('details.manual').open = true
      return
    }
    if (!text.trim()) { scErr.textContent = '剪贴板是空的。请先运行快捷指令。'; scErr.classList.remove('hidden'); return }
    doImport(text)
  })
  root.querySelector('#pastego').addEventListener('click', () => doImport(root.querySelector('#pastebox').value))
  for (const a of root.querySelectorAll('[data-go]')) a.addEventListener('click', (e) => { e.preventDefault(); ctx.go(a.dataset.go) })

  const clear = root.querySelector('#clear')
  if (clear) clear.addEventListener('click', () => {
    if (!confirm('清除已导入的健康数据？训练记录不受影响。')) return
    saveHealth(null)
    toast('已清除健康数据')
    ctx.render()
  })
}

function run(file, root, ctx) {
  if (worker) worker.terminate()
  const bar = root.querySelector('#bar')
  const prog = root.querySelector('#progress')
  const err = root.querySelector('#error')
  err.classList.add('hidden')
  bar.classList.remove('hidden')
  prog.classList.remove('hidden')
  prog.textContent = `正在读取 ${file.name}…`
  bar.firstElementChild.style.width = '0%'
  worker = new Worker(new URL('../parse.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const m = e.data
    if (m.kind === 'progress') {
      bar.firstElementChild.style.width = Math.round(m.ratio * 100) + '%'
      prog.textContent = `正在解析… ${Math.round(m.ratio * 100)}% · 已读 ${m.records.toLocaleString()} 条记录`
    } else if (m.kind === 'done') {
      worker.terminate()
      worker = null
      if (!saveHealth(keepNewer(m.data, getHealth()))) {
        showErr('解析完成，但浏览器存储空间不够，没能保存。')
        return
      }
      toast(`导入完成：${m.data.meta.records.toLocaleString()} 条记录`)
      if (location.hash === '#data') ctx.render()
    } else if (m.kind === 'error') {
      worker.terminate()
      worker = null
      showErr(m.message)
    }
  }
  worker.onerror = (e) => {
    worker = null
    showErr('解析出错：' + (e.message || '浏览器可能内存不够。可以换电脑上的浏览器试试。'))
  }
  worker.postMessage({ file })

  function showErr(msg) {
    const er = document.getElementById('error')
    if (!er) { toast(msg, 5000); return }
    document.getElementById('bar')?.classList.add('hidden')
    document.getElementById('progress')?.classList.add('hidden')
    er.textContent = msg
    er.classList.remove('hidden')
  }
}

function summaryHtml(h, today) {
  const s = healthSummary(h, today)
  const m = h.meta
  const L = h.latest
  const latest = [
    L.weight ? `体重 ${L.weight.v} kg <span class="muted">（${L.weight.date}）</span>` : '',
    L.height ? `身高 ${L.height.v} cm` : '',
    L.bodyFat ? `体脂率 ${L.bodyFat.v}% <span class="muted">（${L.bodyFat.date}）</span>` : '',
    L.vo2max ? `VO₂max ${L.vo2max.v} <span class="muted">（${L.vo2max.date}）</span>` : '',
  ].filter(Boolean)
  const rows = recentDays(h, 21).reverse()
  return `
    <div class="card">
      <h3>已导入 <small>${s.stale ? `<span class="warn-text">${s.age} 天前的数据</span>` : ''}</small></h3>
      <dl class="meta">
        ${m.fileName ? `<dt>导出文件</dt><dd>${esc(m.fileName)}</dd><dt>导出时间</dt><dd>${esc(m.exportDate || '—')}</dd>` : ''}
        ${m.syncedAt ? `<dt>快捷指令</dt><dd>${(() => { const d = new Date(m.syncedAt); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.toTimeString().slice(0, 5)}` })()}</dd>` : ''}
        <dt>保留范围</dt><dd>${esc(m.from || '—')} 至 ${esc(m.to || '—')}</dd>
        <dt>运动记录</dt><dd>${h.workouts.length} 次</dd>
        ${latest.length ? `<dt>最新</dt><dd>${latest.join('<br>')}</dd>` : ''}
      </dl>
      <button class="link danger" id="clear">清除健康数据</button>
    </div>
    <div class="card">
      <h3>最近 21 天</h3>
      <div class="tablewrap"><table class="days">
        <thead><tr><th>日期</th><th>睡眠</th><th>HRV</th><th>静息心率</th><th>步数</th><th>运动</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td>${shortDate(r.date)}</td>
          <td>${r.sleep && r.sleep.asleep != null ? fmtMin(r.sleep.asleep) : '—'}</td>
          <td>${r.hrv ?? '—'}</td>
          <td>${r.rhr ?? '—'}</td>
          <td>${r.steps != null ? r.steps.toLocaleString() : '—'}</td>
          <td>${r.workouts.map((w) => `${esc(workoutName(w.type))} ${w.min ?? '?'}分`).join('<br>') || '—'}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>
  `
}
