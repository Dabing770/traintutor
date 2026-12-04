// 快捷指令同步：解析、合并、保存
import { getHealth, saveHealth } from './store.js'
import { parseShortcutText, mergeHealth } from './lib/shortcut.js'

/** 导入快捷指令的文字，返回一句给人看的结果 */
export function importShortcutText(text) {
  const fresh = parseShortcutText(text)
  const merged = mergeHealth(getHealth(), fresh)
  if (!saveHealth(merged)) throw new Error('浏览器存储空间不够，没能保存。')
  const nights = Object.keys(fresh.sleep).length
  const days = Object.keys(fresh.days).length
  const parts = []
  if (nights) parts.push(`睡眠 ${nights} 晚`)
  if (days) parts.push(`心率数据 ${days} 天`)
  if (fresh.latest.weight) parts.push('体重')
  return `已同步：${parts.join('、') || '没有新数据'}${fresh.meta.skipped ? `（${fresh.meta.skipped} 条日期没认出来）` : ''}`
}
