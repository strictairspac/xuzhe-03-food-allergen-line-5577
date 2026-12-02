import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "line", "label": "复核范围", "type": "select", "options": ["双线", "凉配线", "烘烤线"]},
  {"key": "mode", "label": "清场确认", "type": "select", "options": ["凭证必填", "观察擦拭即可"]},
]

export const scenarios: Scenario[] = [
  {"name": "双线联审", "description": "检查两条线，清场需要具备复核凭证。", "values": {"line": "双线", "mode": "凭证必填"}},
  {"name": "凉配严格复核", "description": "只看凉配作业，分开筛检缺失声明和同线尾迹风险。", "values": {"line": "凉配线", "mode": "凭证必填"}},
  {"name": "对照宽松假设", "description": "在培训推演中比较忽略凭证会漏报多少情况。", "values": {"line": "双线", "mode": "观察擦拭即可"}},
]
