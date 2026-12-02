import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "order", "label": "批次序号", "type": "number", "unit": "", "min": 1, "max": 100, "step": 1},
  {"key": "line", "label": "线别", "type": "select", "options": ["凉配线", "烘烤线"]},
  {"key": "step", "label": "作业", "type": "select", "options": ["配餐批次", "有复核清场", "无复核清场"]},
  {"key": "ingredients", "label": "配方原料（顿号分隔）", "type": "text"},
  {"key": "label", "label": "标签声明（顿号分隔）", "type": "text"},
]

export const seedRecords: Item[] = [
  {"id": "AL01", "name": "芝麻拌面", "group": "凉配", "values": {"order": 1, "line": "凉配线", "step": "配餐批次", "ingredients": "芝麻、小麦", "label": "小麦"}, "note": "样例标签只有小麦。"},
  {"id": "AL02", "name": "擦拭台面", "group": "凉配", "values": {"order": 2, "line": "凉配线", "step": "无复核清场", "ingredients": "无", "label": "无"}, "note": "只留了擦拭签名。"},
  {"id": "AL03", "name": "凉拌黄瓜", "group": "凉配", "values": {"order": 3, "line": "凉配线", "step": "配餐批次", "ingredients": "无", "label": "无"}, "note": "先后顺序比配方备注重要。"},
  {"id": "AL04", "name": "换板交接", "group": "凉配", "values": {"order": 4, "line": "凉配线", "step": "有复核清场", "ingredients": "无", "label": "无"}, "note": "样板清场单有复核字段。"},
  {"id": "AL05", "name": "拌饭便当", "group": "凉配", "values": {"order": 5, "line": "凉配线", "step": "配餐批次", "ingredients": "大豆", "label": "无"}, "note": "培训用标签漏写大豆。"},
  {"id": "AL06", "name": "原味奶卷", "group": "热配", "values": {"order": 1, "line": "烘烤线", "step": "配餐批次", "ingredients": "乳、小麦", "label": "乳、小麦"}, "note": "标签上两项都有。"},
  {"id": "AL07", "name": "香烤土豆", "group": "热配", "values": {"order": 2, "line": "烘烤线", "step": "配餐批次", "ingredients": "无", "label": "无"}, "note": "紧接原味奶卷批次。"},
]
