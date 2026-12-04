// 几个页面共用的片段
import { esc } from '../util.js'

export const VERDICT_CLASS = { 训练: 'go', 力量: 'go', 轻量: 'light', 有氧: 'cardio', 休息: 'rest' }

export function badge(text) {
  return `<span class="badge ${VERDICT_CLASS[text] || ''}">${esc(text)}</span>`
}

/** AI 给的动作列表 */
export function exercisesHtml(list) {
  if (!Array.isArray(list) || !list.length) return ''
  return `<ol class="exlist">${list.map((e) => {
    const reps = e.reps == null ? '' : String(e.reps).trim()
    const dose = [e.sets ? `${e.sets} 组` : '', reps ? (/^[\d\s\-–~～,，、/]+$/.test(reps) ? `${reps} 次` : reps) : ''].filter(Boolean).join(' × ')
    const meta = [dose, e.load, e.rest ? `休息 ${e.rest}` : ''].filter(Boolean).map(esc).join(' · ')
    return `<li><div class="exname">${esc(e.name)}</div>${meta ? `<div class="exmeta">${meta}</div>` : ''}${e.tip ? `<div class="extip">${esc(e.tip)}</div>` : ''}</li>`
  }).join('')}</ol>`
}

/** AI 生成时显示的进度文字 */
export function progressText(p) {
  if (!p) return '正在连接 DeepSeek…'
  if (p.chars > 0) return `正在生成… 已写 ${p.chars} 字`
  if (p.thought > 0) return `正在思考… ${p.thought} 字`
  return '正在连接 DeepSeek…'
}

/** 把 AI 动作转换成训练记录的一行 */
export function toLogItem(e) {
  const kg = String(e.load || '').match(/(\d+(?:\.\d+)?)\s*(?:kg|公斤|千克)/i)
  return { name: e.name || '', sets: e.sets ? String(e.sets) : '', reps: e.reps ? String(e.reps) : '', weight: kg ? kg[1] : '' }
}

export function chips(name, options, selected, cls = '') {
  return `<div class="chips ${cls}">${options.map((o) => `<label class="chip"><input type="checkbox" name="${esc(name)}" value="${esc(o)}"${selected.includes(o) ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`
}

export function segmented(name, options, value) {
  return `<div class="seg">${options.map((o) => `<label><input type="radio" name="${esc(name)}" value="${esc(o)}"${o === value ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`
}

export const checked = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((i) => i.value)
