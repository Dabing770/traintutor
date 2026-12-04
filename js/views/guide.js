// 快捷指令设置说明
import { esc, toast } from '../util.js'

const tok = (s) => `<span class="token">${esc(s)}</span>`
const ISO = ' <span class="note">← 日期格式 ISO 8601，含时间</span>'

export function render(root, ctx) {
  const site = location.origin + location.pathname
  const hkUrl = site + '#hk='
  const pasteUrl = site + '#paste'
  root.innerHTML = `
    <h2 class="page">设置快捷指令</h2>
    <div class="card">
      <p>做好以后，点一下主屏幕上的「训练助手」快捷指令，它会读取最近 8 晚的睡眠、21 天的心率变异性（HRV）、30 天的静息心率和最近一次体重，然后打开训练助手并自动导入。</p>
      <p class="muted small">只需设置一次，大约 15 分钟。数据放在网址 # 后面的部分传给网页，这部分不会发送到任何服务器；网页读完会马上从地址栏删掉。快捷指令读不到运动记录和步数，所以训练记录照常在「记录」页填写。</p>
    </div>

    <div class="card guide">
      <h3>准备</h3>
      <ol>
        <li>打开 iPhone 上的「快捷指令」App，点右上角 <b>＋</b> 新建，把名字改成 <b>训练助手</b>。</li>
        <li>下面每一步都是：在底部「搜索操作」里输入动作名，点它加进来。按顺序一共 16 个动作。</li>
        <li><b>插入变量</b>的方法：光标放在文本里要插入的位置，点键盘上方的 ${tok('健康样本')}，再点一下刚插进去的蓝色标签，在列表里选要的项目（比如「开始日期」）。选了日期时，同一个面板里把「日期格式」设为 <b>ISO 8601</b>，并打开「包括 ISO 8601 时间」。</li>
        <li>下面灰框里：黑字照着输入，蓝色标签是插入的变量，灰色小字只是说明，不用输入。</li>
      </ol>
    </div>

    <div class="card guide">
      <h3>一、睡眠</h3>
      <ol start="1">
        <li><b>查找健康样本</b>：「类型」选 <b>睡眠</b>；点「添加过滤条件」，改成「开始日期」「在最近」<b>8 天</b>；「限制」保持关闭。</li>
        <li><b>文本</b>：逐行输入（每行结尾按换行）：
          <pre>[sleep]
#start
${tok('健康样本 › 开始日期')}${ISO}
#end
${tok('健康样本 › 结束日期')}${ISO}
#value
${tok('健康样本 › 值')}
#source
${tok('健康样本 › 来源')}</pre></li>
        <li><b>添加到变量</b>：变量名输入 <b>健康数据</b>。</li>
      </ol>
    </div>

    <div class="card guide">
      <h3>二、心率变异性</h3>
      <ol start="4">
        <li><b>查找健康样本</b>：「类型」选 <b>心率变异性</b>；「开始日期」「在最近」<b>21 天</b>。</li>
        <li><b>文本</b>：
          <pre>[hrv]
#start
${tok('健康样本 › 开始日期')}${ISO}
#value
${tok('健康样本 › 值')}</pre></li>
        <li><b>添加到变量</b>：选 <b>健康数据</b>。</li>
      </ol>
    </div>

    <div class="card guide">
      <h3>三、静息心率</h3>
      <ol start="7">
        <li><b>查找健康样本</b>：「类型」选 <b>静息心率</b>；「开始日期」「在最近」<b>30 天</b>。</li>
        <li><b>文本</b>：
          <pre>[rhr]
#start
${tok('健康样本 › 开始日期')}${ISO}
#value
${tok('健康样本 › 值')}</pre></li>
        <li><b>添加到变量</b>：选 <b>健康数据</b>。</li>
      </ol>
    </div>

    <div class="card guide">
      <h3>四、体重 <small>可选，不称体重可以跳过</small></h3>
      <ol start="10">
        <li><b>查找健康样本</b>：「类型」选 <b>体重</b>；不加日期条件；「排序方式」选「开始日期」、「最新的优先」；打开「限制」，数量 <b>1</b>。</li>
        <li><b>文本</b>：
          <pre>[weight]
#start
${tok('健康样本 › 开始日期')}${ISO}
#value
${tok('健康样本 › 值')}
#unit
${tok('健康样本 › 单位')}</pre></li>
        <li><b>添加到变量</b>：选 <b>健康数据</b>。</li>
      </ol>
    </div>

    <div class="card guide">
      <h3>五、打开训练助手</h3>
      <ol start="13">
        <li><b>文本</b>：只插入变量 ${tok('健康数据')}（点键盘上方的「选择变量」找到它）。</li>
        <li><b>URL 编码</b>：选「编码」，输入是上一步的 ${tok('文本')}。</li>
        <li><b>文本</b>：先粘贴下面这个网址，紧接着插入 ${tok('URL 编码的文本')}，中间不要有空格或换行：
          <div class="copyrow"><code>${esc(hkUrl)}</code><button type="button" class="ghost small-btn" data-copy="${esc(hkUrl)}">复制</button></div></li>
        <li><b>打开 URL</b>：输入是上一步的 ${tok('文本')}。</li>
      </ol>
    </div>

    <div class="card guide">
      <h3>第一次运行</h3>
      <ol>
        <li>点右下角 ▶ 运行。iPhone 会问是否允许读取健康数据，把睡眠、心率变异性、静息心率、体重都打开「允许」。</li>
        <li>Safari 会打开训练助手，底部出现「已同步：睡眠 … 晚」就成功了。</li>
        <li>在快捷指令里点底部的分享按钮 →「添加到主屏幕」。以后每天点这个图标打开训练助手。</li>
      </ol>
    </div>

    <div class="card guide warn-card">
      <h3>重要：在 Safari 里使用</h3>
      <p>快捷指令总是在 <b>Safari</b> 里打开网页。iPhone 上用 Safari「添加到主屏幕」做的网页图标和 Safari 里的网页，数据是分开存的。所以：</p>
      <ul>
        <li>DeepSeek 密钥、目标和训练记录，要在快捷指令打开的这个 Safari 页面里填。</li>
        <li>以前用 Safari「添加到主屏幕」做的训练助手图标可以删掉，改用快捷指令的图标。</li>
        <li>如果超过 7 天没打开这个网页，Safari 可能清掉它保存的数据。平时常用就没事；要隔很久不用的话，先在「设置」里导出备份。</li>
      </ul>
    </div>

    <div class="card guide">
      <h3>出问题时</h3>
      <ul>
        <li><b>提示“日期格式没认出来”</b>：回到第 2、5、8、11 步，点每个日期变量，把日期格式设为 ISO 8601 并打开“包括 ISO 8601 时间”。</li>
        <li><b>点蓝色「健康样本」后找不到「开始日期」</b>：在「文本」前面加一个「获取健康样本的详细信息」动作，选「开始日期」，再把它的结果插进文本。其他项目同理。</li>
        <li><b>运行后网页没提示同步，或者打不开</b>（数据太多网址太长）：把第 14—16 步换成「拷贝到剪贴板」（输入是第 13 步的文本）和「打开 URL」：
          <div class="copyrow"><code>${esc(pasteUrl)}</code><button type="button" class="ghost small-btn" data-copy="${esc(pasteUrl)}">复制</button></div>
          网页打开后点「从剪贴板导入」。</li>
        <li><b>提示数据是空的</b>：iPhone「设置」→「健康」→「数据访问与设备」→「快捷指令」，打开要读取的项目。睡眠需要手表开启睡眠跟踪。</li>
        <li><b>锁屏时运行没有数据</b>：iPhone 锁屏时健康数据是加密的，要在解锁状态下运行。</li>
      </ul>
    </div>
    <p class="center"><a href="#data" data-go="data">返回数据页</a></p>
  `

  for (const b of root.querySelectorAll('[data-copy]')) {
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copy)
        toast('已复制')
      } catch (e) {
        toast('复制失败，请长按网址手动复制')
      }
    })
  }
  for (const a of root.querySelectorAll('[data-go]')) a.addEventListener('click', (e) => { e.preventDefault(); ctx.go(a.dataset.go) })
}
