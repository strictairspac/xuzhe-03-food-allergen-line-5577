import type { Finding, Item, Mark, Parameters, Result } from '../core/types'

function allergens(input: string): Set<string> {
  return new Set(input.split(/[、，,;；]/u).map(word => word.trim()).filter(word => word && word !== '无'))
}

export function evaluate(items: Item[], p: Parameters): Result {
  const scope = String(p.line)
  const loose = p.mode === '观察擦拭即可'
  const ordered = items.filter(item => scope === '双线' || item.values.line === scope)
    .sort((left, right) => String(left.values.line).localeCompare(String(right.values.line), 'zh')
      || Number(left.values.order) - Number(right.values.order) || left.id.localeCompare(right.id))
  const traces = new Map<string, Map<string, string>>()
  const findings: Finding[] = []
  const marks: Mark[] = []
  let reviewCount = 0
  let processed = 0
  let clearings = 0
  let unresolvedClearings = 0
  for (const item of ordered) {
    const line = String(item.values.line)
    const active = traces.get(line) ?? new Map<string, string>()
    traces.set(line, active)
    if (item.values.step !== '配餐批次') {
      const accepted = item.values.step === '有复核清场' || loose
      if (accepted) {
        active.clear()
        clearings++
      } else {
        unresolvedClearings++
      }
      findings.push({
        id: item.id, title: item.name, tone: accepted ? 'neutral' : 'warn',
        detail: accepted ? `${line}的推演残留已清空。` : `${line}缺复核凭证，推演沿用上批尾迹。`,
        value: accepted ? '已重置' : '待补凭证',
      })
      continue
    }

    processed++
    const own = allergens(String(item.values.ingredients))
    const declared = allergens(String(item.values.label))
    const missing = [...own].filter(key => !declared.has(key))
    const exposed = [...active].filter(([key]) => !own.has(key) && !declared.has(key))
    const risks = missing.length + exposed.length
    if (risks) reviewCount++
    const gaps = missing.length ? `配方缺项 ${missing.join('、')}。` : ''
    const tails = exposed.length ? `同线尾迹 ${exposed.map(([key, from]) => `${key}（${from}）`).join('、')}。` : ''
    findings.push({
      id: item.id, title: item.name, tone: risks ? 'warn' : 'good',
      detail: risks ? gaps + tails : '样本标签已覆盖配方和记录中的尾迹。',
      value: risks ? `${risks} 项差异` : '已核对',
    })
    marks.push({ label: item.name, value: risks, group: line })
    for (const key of own) active.set(key, item.name)
  }

  return {
    headline: processed ? `${scope}有 ${reviewCount} 笔待核对` : '暂无配餐批次可核对',
    summary: `本轮检查了 ${processed} 笔样例配餐批次，并核对换线记录。供培训交接使用。`,
    metrics: [
      { label: '待核对配餐', value: String(reviewCount), detail: '按批次去重计数' },
      { label: '尾迹已重置', value: String(clearings), detail: '满足当前演练清场条件' },
      { label: '待补清场证据', value: String(unresolvedClearings), detail: '证据不足的清场不重置尾迹' },
    ],
    findings,
    plot: { title: '批次待确认项', unit: '项', variant: 'bars', marks },
  }
}
