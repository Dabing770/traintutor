// 「设置」：DeepSeek 密钥、模型、个人情况、备份
import { esc, toast, download, todayStr } from '../util.js'
import { getSettings, saveSettings, getHealth, MODELS, exportAll, importAll, clearAll } from '../store.js'
import { testKey } from '../ai.js'
import { ageFromBirth } from '../metrics.js'

const GOALS = ['减脂', '增肌', '提高力量', '提高体能', '保持健康']
const LEVELS = ['新手（不到半年）', '有一些经验', '经验丰富（两年以上）']
const PLACES = ['健身房', '家里', '户外', '徒手']

export function render(root, ctx) {
  const s = getSettings()
  const p = s.profile
  const h = getHealth()
  const hkAge = h ? ageFromBirth(h.meta.birthDate, ctx.today) : null
  const sel = (name, opts, v) => `<select name="${name}">${opts.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`

  root.innerHTML = `
    <h2 class="page">设置</h2>
    <form class="card" id="keyform" autocomplete="off">
      <h3>DeepSeek 密钥</h3>
      <p class="muted small">在 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener">platform.deepseek.com</a> 创建 API key 并充值。密钥只保存在这个浏览器里，只会发给 api.deepseek.com；换手机或电脑要再填一次。</p>
      <div class="keyrow">
        <input type="password" name="key" placeholder="sk-..." value="${esc(s.apiKey)}" spellcheck="false" autocapitalize="off">
        <button type="button" class="ghost" id="show">显示</button>
      </div>
      <div class="actions"><button type="submit" class="primary">保存密钥</button><button type="button" class="secondary" id="test">测试</button></div>
      <p class="small" id="keymsg"></p>
      <label class="field"><span class="lbl">模型</span><select name="model">${MODELS.map((m) => `<option value="${m.id}"${m.id === s.model ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
      <label class="field check"><input type="checkbox" name="thinking"${s.thinking ? ' checked' : ''}><span>深度思考 <small class="muted">更周到，但要多等几十秒</small></span></label>
    </form>

    <form class="card" id="profile">
      <h3>我的情况 <small>改了自动保存</small></h3>
      <div class="row2">
        <label class="field"><span class="lbl">目标</span>${sel('goal', GOALS, p.goal)}</label>
        <label class="field"><span class="lbl">训练经验</span>${sel('level', LEVELS, p.level)}</label>
      </div>
      <div class="row2">
        <label class="field"><span class="lbl">每周想练几天</span><input type="number" name="daysPerWeek" min="1" max="7" value="${esc(p.daysPerWeek)}"></label>
        <label class="field"><span class="lbl">每次多少分钟</span><input type="number" name="minutes" min="10" max="240" step="5" value="${esc(p.minutes)}"></label>
      </div>
      <div class="row2">
        <label class="field"><span class="lbl">平时在哪练</span>${sel('place', PLACES, p.place)}</label>
        <label class="field"><span class="lbl">性别</span>${sel('sex', ['', '男', '女'], p.sex)}</label>
      </div>
      <label class="field"><span class="lbl">器械（在家练时填）</span><input type="text" name="equipment" maxlength="200" placeholder="比如：一对 20kg 可调哑铃、弹力带、单杠" value="${esc(p.equipment)}"></label>
      <div class="row3">
        <label class="field"><span class="lbl">年龄</span><input type="number" name="age" min="10" max="100" placeholder="${hkAge ? `健康 App：${hkAge}` : ''}" value="${esc(p.age)}"></label>
        <label class="field"><span class="lbl">身高 cm</span><input type="number" name="height" min="100" max="230" placeholder="${h && h.latest.height ? esc(h.latest.height.v) : ''}" value="${esc(p.height)}"></label>
        <label class="field"><span class="lbl">体重 kg</span><input type="number" name="weight" min="30" max="250" step="0.1" placeholder="${h && h.latest.weight ? esc(h.latest.weight.v) : ''}" value="${esc(p.weight)}"></label>
      </div>
      <p class="muted small">年龄、身高、体重不填时，用健康 App 里的数据（灰色的数字）。健康 App 里的生日如果填错了，请在这里填实际年龄。</p>
      <label class="field"><span class="lbl">伤病或限制</span><textarea name="limits" rows="2" maxlength="400" placeholder="比如：右膝做深蹲会痛；腰不好不做硬拉">${esc(p.limits)}</textarea></label>
      <label class="field"><span class="lbl">其他想让教练知道的</span><textarea name="notes" rows="2" maxlength="400" placeholder="比如：喜欢自由重量；不喜欢跑步；想练出引体向上">${esc(p.notes)}</textarea></label>
    </form>

    <div class="card">
      <h3>备份</h3>
      <p class="muted small">训练记录只存在这个浏览器里。换设备或清理浏览器前，先导出备份；在新设备上导入即可（备份里不含密钥）。</p>
      <div class="actions">
        <button class="secondary" id="export">导出备份</button>
        <label class="button secondary">导入备份<input type="file" id="import" accept=".json,application/json" hidden></label>
      </div>
      <button class="link danger" id="wipe">清除这个浏览器里的全部数据</button>
    </div>
    <p class="fineprint">训练助手 · 建议由 AI 生成，仅供参考，不是医疗建议。</p>
  `

  // ---- 密钥 ----
  const kf = root.querySelector('#keyform')
  const msg = root.querySelector('#keymsg')
  const setMsg = (t, cls = '') => { msg.textContent = t; msg.className = 'small ' + cls }
  root.querySelector('#show').addEventListener('click', (e) => {
    const shown = kf.key.type === 'text'
    kf.key.type = shown ? 'password' : 'text'
    e.target.textContent = shown ? '显示' : '隐藏'
  })
  kf.addEventListener('submit', (e) => {
    e.preventDefault()
    const cur = getSettings()
    cur.apiKey = kf.key.value.trim()
    saveSettings(cur)
    setMsg(cur.apiKey ? '已保存。以后打开就能直接用。' : '已清除密钥。', 'ok')
  })
  root.querySelector('#test').addEventListener('click', async () => {
    const key = kf.key.value.trim()
    if (!key) { setMsg('请先填写密钥。', 'bad'); return }
    setMsg('正在测试…')
    try {
      const models = await testKey(key)
      setMsg(`密钥可用 ✓ 可用模型：${models.join('、') || '（未列出）'}`, 'ok')
    } catch (err) {
      setMsg(err.message, 'bad')
    }
  })
  kf.addEventListener('change', (e) => {
    if (e.target.name !== 'model' && e.target.name !== 'thinking') return
    const cur = getSettings()
    cur.model = kf.model.value
    cur.thinking = kf.thinking.checked
    saveSettings(cur)
    toast('已保存')
  })

  // ---- 个人情况 ----
  const pf = root.querySelector('#profile')
  pf.addEventListener('change', () => {
    const cur = getSettings()
    for (const k of Object.keys(cur.profile)) {
      const el = pf.elements[k]
      if (!el) continue
      cur.profile[k] = el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value.trim()
    }
    saveSettings(cur)
    toast('已保存')
  })

  // ---- 备份 ----
  root.querySelector('#export').addEventListener('click', () => {
    download(`训练助手备份-${todayStr()}.json`, JSON.stringify(exportAll(), null, 1))
  })
  root.querySelector('#import').addEventListener('change', async (e) => {
    const f = e.target.files[0]
    if (!f) return
    try {
      importAll(JSON.parse(await f.text()))
      toast('已导入备份')
      ctx.render()
    } catch (err) {
      toast('导入失败：' + err.message, 5000)
    }
  })
  root.querySelector('#wipe').addEventListener('click', () => {
    if (!confirm('清除这个浏览器里的全部数据？包括密钥、训练记录、计划和健康数据。删除后不能恢复，建议先导出备份。')) return
    clearAll()
    toast('已清除')
    ctx.render()
  })
}
