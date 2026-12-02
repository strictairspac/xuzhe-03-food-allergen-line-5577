import type { Field, InputValue, Item } from './types'
import { validateFields } from './validation'
import { meta } from './workspace'
import { bumpDrafts } from './draftBus'

export type DraftRef = 'name' | 'group' | 'note' | `values.${string}`
export type DraftStatus = 'editing' | 'conflicts' | 'deleted' | 'failed'
export type DraftChoice = 'mine' | 'saved'

export type DraftConflict = {
  ref: DraftRef
  label: string
  saved: InputValue | ''
  mine: InputValue | ''
}

export type Draft = {
  recordId: string
  base: Item | null
  values: Item
  dirty: DraftRef[]
  conflicts: DraftRef[]
  status: DraftStatus
  message?: string
  createdAt: string
  updatedAt: string
}

export type MergeOutcome = {
  status: 'saved' | 'conflicts' | 'deleted' | 'error'
  item?: Item
  draft: Draft
  conflicts: DraftConflict[]
  message: string
  changed: boolean
}

export type ChoiceOutcome = {
  status: 'saved' | 'conflicts' | 'deleted' | 'error'
  draft: Draft
  item?: Item
  message: string
  changed: boolean
}

const prefix = meta.slug + ':draft:v1:'
const tabStoreKey = meta.slug + ':tab'

let tabCache = ''

/** 每个标签页各持一份草稿，互不覆盖；刷新后仍能找回本标签页的草稿。 */
export function tabId() {
  if (tabCache) return tabCache
  try {
    tabCache = sessionStorage.getItem(tabStoreKey) ?? ''
  } catch {
    tabCache = ''
  }
  if (!tabCache) {
    tabCache = 'tab-' + crypto.randomUUID().slice(0, 8)
    try {
      sessionStorage.setItem(tabStoreKey, tabCache)
    } catch {
      // 会话存储不可用时仍使用内存中的 id
    }
  }
  return tabCache
}

export function nowIso() {
  return new Date().toISOString()
}


export function cloneItem(item: Item): Item {
  return JSON.parse(JSON.stringify(item)) as Item
}

export function cloneDraft(draft: Draft): Draft {
  return JSON.parse(JSON.stringify(draft)) as Draft
}

export function draftKey(recordId: string, tab = tabId()) {
  return prefix + tab + ':' + recordId
}

export function createDraft(source: Item, fields: Field[]): Draft {
  const recordId = source.id || crypto.randomUUID()
  const values = cloneItem(source)
  values.id = recordId
  for (const field of fields) {
    if (!(field.key in values.values)) values.values[field.key] = field.type === 'select' ? (field.options?.[0] ?? '') : ''
  }
  const at = nowIso()
  const base = source.id ? cloneItem(source) : null
  return { recordId, base, values, dirty: [], conflicts: [], status: 'editing', createdAt: at, updatedAt: at }
}

export function readRef(item: Item, ref: DraftRef): InputValue | undefined {
  if (ref === 'name' || ref === 'group' || ref === 'note') return item[ref]
  return item.values[ref.slice('values.'.length)]
}

export function writeRef(item: Item, ref: DraftRef, value: InputValue) {
  if (ref === 'name' || ref === 'group' || ref === 'note') item[ref] = String(value)
  else item.values[ref.slice('values.'.length)] = value
}

export function refLabel(ref: DraftRef, fields: Field[]) {
  if (ref === 'name') return '记录名称'
  if (ref === 'group') return '记录分组'
  if (ref === 'note') return '备注'
  return fields.find(field => field.key === ref.slice('values.'.length))?.label ?? ref.slice('values.'.length)
}

export function markDraftChange(draft: Draft, ref: DraftRef, value: InputValue) {
  const hadConflict = draft.conflicts.includes(ref)
  writeRef(draft.values, ref, value)
  const original = draft.base ? readRef(draft.base, ref) : undefined
  draft.conflicts = draft.conflicts.filter(item => item !== ref)
  if (draft.base && original === value) draft.dirty = draft.dirty.filter(item => item !== ref)
  else if (!draft.dirty.includes(ref)) draft.dirty.push(ref)
  draft.updatedAt = nowIso()
  draft.message = hadConflict ? '已修改该项，保存时按最新已保存值重新比对。' : undefined
  draft.status = draft.conflicts.length ? 'conflicts' : 'editing'
}

export function persistDraft(draft: Draft): string {
  try {
    localStorage.setItem(draftKey(draft.recordId), JSON.stringify(draft))
    bumpDrafts()
    return ''
  } catch {
    return '浏览器无法保存草稿，请释放存储空间后重试。'
  }
}

export function clearDraft(recordId: string, tab = tabId()): string {
  try {
    localStorage.removeItem(draftKey(recordId, tab))
    bumpDrafts()
    return ''
  } catch {
    return '浏览器无法清除草稿，请释放存储空间后重试。'
  }
}

export function loadDraft(recordId: string, tab = tabId()): Draft | undefined {
  try {
    const raw = localStorage.getItem(draftKey(recordId, tab))
    return raw ? validDraft(JSON.parse(raw)) : undefined
  } catch {
    return undefined
  }
}

export type StoredDraft = { key: string; tab: string; draft: Draft }

export function listDrafts(tab?: string): StoredDraft[] {
  const drafts: StoredDraft[] = []
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (!key || !key.startsWith(prefix)) continue
      const rest = key.slice(prefix.length)
      const split = rest.indexOf(':')
      if (split < 0) continue
      const entryTab = rest.slice(0, split)
      if (tab !== undefined && entryTab !== tab) continue
      const draft = validDraft(JSON.parse(localStorage.getItem(key) ?? 'null'))
      if (draft) drafts.push({ key, tab: entryTab, draft })
    }
  } catch {
    return []
  }
  return drafts.sort((left, right) => right.draft.updatedAt.localeCompare(left.draft.updatedAt))
}

function validDraft(data: unknown): Draft | undefined {
  const draft = data as Draft | null
  if (!draft || typeof draft.recordId !== 'string' || !draft.values || !draft.values.values) return
  if (!Array.isArray(draft.dirty)) draft.dirty = []
  if (!Array.isArray(draft.conflicts)) draft.conflicts = []
  if (!draft.status) draft.status = 'editing'
  if (!draft.base) draft.base = null
  if (!draft.createdAt) draft.createdAt = draft.updatedAt || nowIso()
  if (!draft.updatedAt) draft.updatedAt = nowIso()
  return draft
}

const statusLabels: Record<DraftStatus, string> = {
  editing: '待保存草稿',
  conflicts: '待选择',
  deleted: '原记录已删除',
  failed: '保存未完成',
}

export function draftStatusLabel(draft: Draft, items: Item[]) {
  if (draft.conflicts.length) return '待选择'
  const saved = items.find(item => item.id === draft.recordId)
  if (draft.base && !saved) return '原记录已删除'
  return statusLabels[draft.status] ?? '待保存草稿'
}

/** 草稿里还有未写入保存记录的内容（含待选择、原记录被删、保存失败）。 */
export function draftPending(draft: Draft, items: Item[]) {
  if (draft.status === 'conflicts' || draft.status === 'deleted' || draft.status === 'failed') return true
  if (draft.conflicts.length || draft.dirty.length) return true
  if (!draft.base) return true
  const saved = items.find(item => item.id === draft.recordId)
  return !saved
}

export function conflictsOf(draft: Draft, fields: Field[]): DraftConflict[] {
  return draft.conflicts.map(ref => ({
    ref,
    label: refLabel(ref, fields),
    saved: (draft.base ? readRef(draft.base, ref) : '') ?? '',
    mine: readRef(draft.values, ref) ?? '',
  }))
}

/** 草稿与已保存记录之间还未落定的字段。 */
export function draftChanges(draft: Draft, items: Item[], fields: Field[]): DraftConflict[] {
  const saved = items.find(item => item.id === draft.recordId)
  const refs = [...new Set([...draft.dirty, ...draft.conflicts])]
  return refs.map(ref => ({
    ref,
    label: refLabel(ref, fields),
    saved: saved ? readRef(saved, ref) ?? '' : '',
    mine: readRef(draft.values, ref) ?? '',
  }))
}

function dropRef(draft: Draft, ref: DraftRef) {
  draft.dirty = draft.dirty.filter(item => item !== ref)
  draft.conflicts = draft.conflicts.filter(item => item !== ref)
}

export function sameItem(left: Item | undefined, right: Item | undefined) {
  return JSON.stringify(left) === JSON.stringify(right)
}



function conflictMessage() {
  return '同一项在另一页改出了不同取值，请选择后继续；未选择的项沿用已保存值。'
}

/** 保存时按最新已保存值逐项比对草稿。 */
export function mergeDraft(draftInput: Draft, current: Item | undefined, fields: Field[]): MergeOutcome {
  const draft = cloneDraft(draftInput)
  if (draft.base && !current) {
    const message = '原记录已在其他标签页删除，保存不会恢复该记录。'
    return { status: 'deleted', draft: { ...draft, status: 'deleted', message }, conflicts: [], message, changed: false }
  }

  const target = current ? cloneItem(current) : cloneItem(draft.values)
  target.id = draft.recordId
  const conflicts: DraftConflict[] = []

  for (const ref of [...new Set([...draft.dirty, ...draft.conflicts])]) {
    const mine = readRef(draft.values, ref) ?? ''
    if (mine === (readRef(target, ref) ?? '')) continue
    if (!current) {
      writeRef(target, ref, mine)
      continue
    }
    const original = draft.base ? readRef(draft.base, ref) ?? '' : ''
    if (!draft.conflicts.includes(ref) && mine === original) continue
    if (!draft.conflicts.includes(ref) && original === (readRef(target, ref) ?? '')) {
      writeRef(target, ref, mine)
      continue
    }
    conflicts.push({ ref, label: refLabel(ref, fields), saved: readRef(target, ref) ?? '', mine })
  }

  target.name = target.name.trim()
  target.group = target.group.trim()
  if (!target.name || !target.group) {
    return { status: 'error', draft, conflicts: [], message: '请填写记录名称和分组。', changed: false }
  }
  const invalid = validateFields(fields, target.values)
  if (invalid) return { status: 'error', draft, conflicts: [], message: invalid, changed: false }

  if (conflicts.length) {
    const next: Draft = {
      ...draft,
      base: cloneItem(target),
      dirty: [...new Set([...draft.dirty.filter(ref => !conflicts.some(entry => entry.ref === ref)), ...conflicts.map(entry => entry.ref)])],
      conflicts: conflicts.map(entry => entry.ref),
      status: 'conflicts',
      message: conflictMessage(),
      updatedAt: nowIso(),
    }
    for (const conflict of conflicts) writeRef(next.values, conflict.ref, conflict.mine)
    return { status: 'conflicts', item: target, draft: next, conflicts, message: conflictMessage(), changed: !current || !sameItem(target, current) }
  }

  const changed = !current || !sameItem(target, current)
  return { status: 'saved', item: target, draft, conflicts: [], message: '', changed }
}

export function chooseDraft(draftInput: Draft, ref: DraftRef, mode: DraftChoice, current: Item | undefined, fields: Field[]): ChoiceOutcome {
  const draft = cloneDraft(draftInput)
  if (draft.base && !current) {
    return { status: 'deleted', draft, message: '原记录已在其他标签页删除，保存不会恢复该记录。', changed: false }
  }
  const mine = readRef(draft.values, ref) ?? ''
  if (!current) {
    draft.base = null
    dropRef(draft, ref)
    return { status: draft.conflicts.length ? 'conflicts' : 'saved', draft, message: '', changed: false }
  }

  const prior = draft.base ? readRef(draft.base, ref) ?? '' : ''
  const saved = readRef(current, ref) ?? ''

  // 选择期间该项又被改动：用最新保存值重新比对，不落定旧选择。
  if (saved !== prior) {
    draft.base = cloneItem(current)
    draft.conflicts = draft.conflicts.includes(ref) ? draft.conflicts : [...draft.conflicts, ref]
    draft.dirty = draft.dirty.includes(ref) ? draft.dirty : [...draft.dirty, ref]
    writeRef(draft.values, ref, mine)
    return { status: 'conflicts', draft, message: '该项又被改动，已按最新保存值重新比对，请重新选择。', changed: false }
  }

  let item: Item | undefined
  if (mode === 'mine' && saved !== mine) {
    const next = cloneItem(current)
    writeRef(next, ref, mine)
    if (!next.name.trim() || !next.group.trim()) return { status: 'error', draft, message: '请填写记录名称和分组。', changed: false }
    const invalid = validateFields(fields, next.values)
    if (invalid) return { status: 'error', draft, message: invalid, changed: false }
    item = next
  }
  if (mode === 'saved') writeRef(draft.values, ref, saved)

  draft.conflicts = draft.conflicts.filter(entry => entry !== ref)
  dropRef(draft, ref)
  draft.base = cloneItem(item ?? current)
  // 仅剩这一项待选时，采纳已保存值后草稿即与记录一致，可以释放草稿。
  if (!draft.conflicts.length && !item) {
    draft.values = cloneItem(current)
    draft.dirty = []
  }
  if (!draft.conflicts.length) {
    draft.status = 'editing'
    draft.message = undefined
    clearDraft(draft.recordId)
  }
  draft.updatedAt = nowIso()
  return { status: draft.conflicts.length ? 'conflicts' : 'saved', draft, item, message: '', changed: Boolean(item) }
}
