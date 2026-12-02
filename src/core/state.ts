import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { chooseDraft as applyChoice, clearDraft, cloneDraft, cloneItem, createDraft as makeDraft, mergeDraft, persistDraft, sameItem } from './drafts'
import type { Draft, DraftRef } from './drafts'
import { readState, writeState, watchState } from './storage'
import { createSnapshot } from './snapshots'
import { validateFields } from './validation'
import type { Item, Parameters, Role, State } from './types'

export type SaveResult = {
  status: 'saved' | 'conflicts' | 'deleted' | 'error'
  message: string
  draft: Draft
  changed: boolean
}

export function createWorkspace() {
  let current: State = readState() ?? { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator' }
  const observers = new Set<() => void>()

  function publish(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  function refresh() {
    current = readState() ?? current
    for (const observer of observers) observer()
  }

  function latest(): State {
    return readState() ?? current
  }

  function writeItem(base: State, item: Item) {
    const items = base.items.some(existing => existing.id === item.id)
      ? base.items.map(existing => existing.id === item.id ? item : existing)
      : [...base.items, item]
    return publish({ ...base, items })
  }

  function fail(draft: Draft, message: string, status: 'failed' | 'deleted' = 'failed'): SaveResult {
    const next: Draft = { ...cloneDraft(draft), status, message }
    persistDraft(next)
    refresh()
    return { status: status === 'deleted' ? 'deleted' : 'error', message, draft: next, changed: false }
  }

  // 其它标签页保存后同步到本页（工作台等页面不重新挂载也能读到最新记录）。
  watchState(refresh)

  return {
    state: () => current,
    subscribe(observer: () => void) {
      observers.add(observer)
      return () => { observers.delete(observer) }
    },
    role(role: Role) {
      return publish({ ...latest(), role })
    },
    newDraft(source: Item) {
      return makeDraft(source, fields)
    },
    detachDraft(input: Draft) {
      const source: Item = { ...cloneItem(input.values), id: '' }
      return makeDraft(source, fields)
    },
    saveDraft(input: Draft): SaveResult {
      if (latest().role !== 'operator') return fail(input, '当前身份仅可查看原始记录。')
      // 写入前重新读取已保存记录；若期间又被改动，就按最新值重新比对。
      for (let attempt = 0; attempt < 3; attempt++) {
        const base = latest()
        const existing = base.items.find(item => item.id === input.recordId)
        const outcome = mergeDraft(cloneDraft(input), existing, fields)

        if (outcome.status === 'deleted') {
          const next: Draft = { ...cloneDraft(input), status: 'deleted', message: outcome.message }
          persistDraft(next)
          return { status: 'deleted', message: outcome.message, draft: next, changed: false }
        }
        if (outcome.status === 'error' || !outcome.item) {
          return fail(input, outcome.message || '保存未完成，请检查输入后重试。')
        }

        const savedItem = outcome.item
        if (!outcome.changed) {
          if (outcome.status === 'conflicts') {
            const next: Draft = { ...cloneDraft(outcome.draft), message: outcome.message }
            persistDraft(next)
            return { status: 'conflicts', message: outcome.message, draft: next, changed: false }
          }
          clearDraft(savedItem.id)
          const next: Draft = {
            ...cloneDraft(input), base: cloneItem(savedItem), values: cloneItem(savedItem),
            dirty: [], conflicts: [], status: 'editing', message: undefined,
          }
          refresh()
          return { status: 'saved', message: '', draft: next, changed: false }
        }

        if (!sameItem(existing, latest().items.find(item => item.id === input.recordId))) continue

        if (outcome.status === 'conflicts') {
          const error = writeItem(latest(), savedItem)
          if (error) return fail(input, error)
          const next: Draft = { ...cloneDraft(outcome.draft), message: outcome.message }
          persistDraft(next)
          return { status: 'conflicts', message: outcome.message, draft: next, changed: true }
        }

        const error = writeItem(latest(), savedItem)
        if (error) return fail(input, error)
        clearDraft(savedItem.id)
        const next: Draft = {
          ...cloneDraft(input), base: cloneItem(savedItem), values: cloneItem(savedItem),
          dirty: [], conflicts: [], status: 'editing', message: undefined,
        }
        return { status: 'saved', message: '', draft: next, changed: true }
      }
      return fail(input, '保存期间记录又被改动，请重试。')
    },
    chooseDraft(input: Draft, ref: DraftRef, mode: 'mine' | 'saved'): SaveResult {
      if (latest().role !== 'operator') return fail(input, '当前身份仅可查看原始记录。')
      // 选择与写入之间若该项又被改动，按最新保存值重新比对（不落定旧选择）。
      for (let attempt = 0; attempt < 3; attempt++) {
        const base = latest()
        const existing = base.items.find(item => item.id === input.recordId)
        const outcome = applyChoice(cloneDraft(input), ref, mode, existing, fields)

        if (outcome.status === 'deleted' || outcome.status === 'error') {
          persistDraft(outcome.draft)
          return {
            status: outcome.status === 'deleted' ? 'deleted' : 'error',
            message: outcome.message || '请检查输入后重试。',
            draft: outcome.draft,
            changed: false,
          }
        }
        if (outcome.item) {
          const fresh = latest().items.find(item => item.id === input.recordId)
          if (!sameItem(existing, fresh)) continue
          const error = writeItem(latest(), outcome.item)
          if (error) return fail(input, error)
        }
        const next: Draft = { ...cloneDraft(outcome.draft), status: outcome.draft.conflicts.length ? 'conflicts' : 'editing' }
        persistDraft(next)
        return { status: outcome.status, message: outcome.message, draft: next, changed: outcome.changed }
      }
      return fail(input, '该项在保存期间又被改动，请重试。')
    },
    remove(id: string) {
      const base = latest()
      if (base.role !== 'operator') return '当前身份仅可查看原始记录。'
      return publish({ ...base, items: base.items.filter(item => item.id !== id) })
    },
    discardDraft(id: string) {
      return clearDraft(id)
    },
    save(source: Item) {
      const base = latest()
      if (base.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return publish({ ...base, items: [...base.items, { ...item, id: crypto.randomUUID() }] })
      return publish({ ...base, items: base.items.map(existing => existing.id === item.id ? item : existing) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      const base = latest()
      if (base.role === 'reader') return '访客仅可查看已有结论。'
      const items = base.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run = createSnapshot(items, parameters, scenario)
        return publish({ ...base, runs: [run, ...base.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      const base = latest()
      if (base.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!base.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (base.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...base.handoffs]
      return publish({ ...base, handoffs })
    },
  }
}

export const workspace = createWorkspace()
