// 在后台线程里解析健康导出，页面不会卡住
import { parseHealthExport } from './lib/health.js'

self.onmessage = async (e) => {
  try {
    const data = await parseHealthExport(e.data.file, {
      windowDays: 90,
      onProgress: (p) => postMessage({ kind: 'progress', ...p }),
    })
    postMessage({ kind: 'done', data })
  } catch (err) {
    postMessage({ kind: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
