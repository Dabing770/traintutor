// DeepSeek 客户端：浏览器直接请求 api.deepseek.com，密钥只存在本机浏览器里。
const API = 'https://api.deepseek.com'

export class ApiError extends Error {
  constructor(code, detail) {
    super(MESSAGES[code] ? MESSAGES[code] + (detail ? `（${detail}）` : '') : detail || code)
    this.code = code
  }
}

const MESSAGES = {
  nokey: '还没有填 DeepSeek 密钥，请先到「设置」里填写。',
  aborted: '已取消。',
  network: '连不上 DeepSeek，请检查网络后重试。',
  http400: 'DeepSeek 拒绝了这次请求',
  http401: '密钥无效，请到「设置」里检查 DeepSeek 密钥。',
  http402: 'DeepSeek 账户余额不足，请先充值。',
  http422: '请求参数有误',
  http429: '请求太频繁，请稍等一会儿再试。',
  http500: 'DeepSeek 服务器出错，请稍后再试。',
  http503: 'DeepSeek 服务器繁忙，请稍后再试。',
  badjson: 'AI 的回复格式不对，请再试一次。',
}

// 第一次请求带“思考开关 + JSON 模式”；如果服务器不认这些参数（400），去掉后再试
let extras = true

async function chat({ key, model, thinking, messages, maxTokens, onProgress, signal }) {
  const body = { model, messages, stream: true, max_tokens: thinking ? maxTokens + 12000 : maxTokens }
  if (extras) {
    body.response_format = { type: 'json_object' }
    body.thinking = { type: thinking ? 'enabled' : 'disabled' }
    if (!thinking) body.temperature = 0.6
  }
  let res
  try {
    res = await fetch(API + '/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
    })
  } catch (err) {
    if (err && err.name === 'AbortError') throw new ApiError('aborted')
    throw new ApiError('network', String(err && err.message))
  }
  if (!res.ok) {
    let msg = ''
    try { msg = ((await res.json()).error || {}).message || '' } catch (e) { /* 不是 JSON */ }
    if (res.status === 400 && extras && /thinking|response_format|json/i.test(msg)) {
      extras = false
      return chat({ key, model, thinking, messages, maxTokens, onProgress, signal })
    }
    throw new ApiError('http' + res.status, msg || res.statusText)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let text = ''
  let thought = 0
  let finish = null
  for (;;) {
    let r
    try { r = await reader.read() } catch (err) {
      if (err && err.name === 'AbortError') throw new ApiError('aborted')
      throw new ApiError('network', String(err && err.message))
    }
    if (r.done) break
    buf += decoder.decode(r.value, { stream: true })
    let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (payload === '[DONE]') continue
      let chunk
      try { chunk = JSON.parse(payload) } catch (e) { continue }
      const choice = chunk.choices && chunk.choices[0]
      if (!choice) continue
      const d = choice.delta || {}
      if (d.reasoning_content) thought += d.reasoning_content.length
      if (d.content) text += d.content
      if (choice.finish_reason) finish = choice.finish_reason
      if (onProgress) onProgress({ thought, chars: text.length })
    }
  }
  return { text, finish }
}

/** 取出第一个完整的 JSON 对象（跳过前后的说明文字和代码块标记） */
function firstObject(t) {
  const a = t.indexOf('{')
  if (a < 0) return null
  let depth = 0
  let inStr = false
  let escd = false
  for (let i = a; i < t.length; i++) {
    const ch = t[i]
    if (inStr) {
      if (escd) escd = false
      else if (ch === '\\') escd = true
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) return t.slice(a, i + 1) }
  }
  return null
}

export function extractJson(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '')
  const obj = firstObject(t)
  if (!obj) throw new Error('no json')
  try { return JSON.parse(obj) } catch (e) { return JSON.parse(obj.replace(/,\s*([}\]])/g, '$1')) }
}

/** 解析失败时让模型重写一次 */
async function askJson(messages, opts, validate) {
  const first = await chat({ ...opts, messages })
  try { const v = extractJson(first.text); if (validate(v)) return v } catch (e) { /* 重试 */ }
  console.warn('[traintutor] AI 输出无法解析，重试。finish =', first.finish, '\n', first.text)
  const hint = first.finish === 'length'
    ? '你上次的输出太长被截断了。这次请写得更简短，只输出 json 对象。'
    : '你上次的输出不是符合要求的 json。这次只输出一个合法的 json 对象，不要任何说明文字或代码块标记。'
  const second = await chat({ ...opts, messages: messages.concat({ role: 'user', content: hint }) })
  try { const v = extractJson(second.text); if (validate(v)) return v } catch (e) { /* 失败 */ }
  console.warn('[traintutor] 重试后仍无法解析。finish =', second.finish, '\n', second.text)
  throw new ApiError('badjson')
}

function opts(settings, maxTokens, onProgress, signal) {
  if (!settings.apiKey) throw new ApiError('nokey')
  return { key: settings.apiKey, model: settings.model || 'deepseek-flash', thinking: settings.thinking, maxTokens, onProgress, signal }
}

export function askToday(messages, settings, onProgress, signal) {
  return askJson(messages, opts(settings, 2500, onProgress, signal), (v) => v && typeof v.verdict === 'string' && (v.exercises == null || Array.isArray(v.exercises)))
}

export function askPlan(messages, settings, onProgress, signal) {
  return askJson(messages, opts(settings, 5000, onProgress, signal), (v) => v && Array.isArray(v.days) && v.days.length > 0)
}

/** 测试密钥：列出账户可用的模型 */
export async function testKey(key) {
  let res
  try {
    res = await fetch(API + '/models', { headers: { Authorization: 'Bearer ' + key } })
  } catch (err) { throw new ApiError('network', String(err && err.message)) }
  if (!res.ok) {
    let msg = ''
    try { msg = ((await res.json()).error || {}).message || '' } catch (e) { /* 不是 JSON */ }
    throw new ApiError('http' + res.status, msg || res.statusText)
  }
  const data = await res.json()
  return (data.data || []).map((m) => m.id)
}
