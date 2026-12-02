<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { fields } from '../domain/records'
import type { Item, InputValue } from '../core/types'
import { conflictsOf, createDraft, draftPending, loadDraft, markDraftChange, persistDraft } from '../core/drafts'
import type { Draft, DraftRef } from '../core/drafts'
import { useWorkspace, workspace } from '../store'
import FieldInput from './FieldInput.vue'

const props = defineProps<{ source: Item; resume?: Draft; detached?: boolean }>()
const emit = defineEmits<{ close: [] }>()

const app = useWorkspace()
const initial = props.resume ?? (props.source.id ? loadDraft(props.source.id) : undefined)
const draft = ref<Draft>(initial ?? createDraft(props.source, fields))
// 新增记录的草稿只在首次改到内容后才落到浏览器存储。
const touched = ref(Boolean(initial) || Boolean(props.source.id))
const resumedAsNew = ref(Boolean(props.detached))
const recovered = ref(Boolean(initial && (initial.dirty.length || initial.conflicts.length || initial.status !== 'editing')))
const error = ref('')
const notice = ref('')
const confirm = ref(false)
const dialog = ref<HTMLElement>()
let previous: HTMLElement | null

const conflicts = computed(() => conflictsOf(draft.value, fields))
const gone = computed(() => Boolean(draft.value.base) && !app.state.items.some(item => item.id === draft.value.recordId))
const blocked = computed(() => gone.value || draft.value.status === 'deleted')
const pending = computed(() => draftPending(draft.value, app.state.items))
const formDisabled = computed(() => blocked.value)
const dirtyCount = computed(() => new Set([...draft.value.dirty, ...draft.value.conflicts]).size)

onMounted(() => {
  previous = document.activeElement as HTMLElement | null
  dialog.value?.querySelector('input')?.focus()
})
onBeforeUnmount(() => { previous?.focus() })

watch(gone, value => {
  if (!value) return
  draft.value = { ...draft.value, status: 'deleted', message: '原记录已在其他标签页删除，保存不会恢复该记录。' }
  persistDraft(draft.value)
})

function update(ref: DraftRef, value: InputValue) {
  if (blocked.value) return
  touched.value = true
  markDraftChange(draft.value, ref, value)
  persistDraft(draft.value)
  error.value = ''
  notice.value = ''
}

function text(ref: 'name' | 'group' | 'note', event: Event) {
  update(ref, (event.target as HTMLInputElement | HTMLTextAreaElement).value)
}

function choice(ref: DraftRef, mode: 'mine' | 'saved') {
  const result = workspace.chooseDraft(draft.value, ref, mode)
  draft.value = result.draft
  error.value = result.status === 'error' || result.status === 'deleted' ? result.message : ''
  notice.value = result.message || (result.status === 'saved' ? '该项已按选择更新。' : '')
  if (result.status === 'saved' && !draftPending(result.draft, app.state.items)) emit('close')
}

function submit() {
  touched.value = true
  if (blocked.value) {
    error.value = '原记录已在其他标签页删除，保存不会恢复该记录。'
    notice.value = ''
    return
  }
  const result = workspace.saveDraft(draft.value)
  draft.value = result.draft
  if (result.status === 'saved') {
    emit('close')
    return
  }
  error.value = result.message || '保存未完成，请检查输入后重试。'
  notice.value = result.status === 'conflicts' ? '其他改动已保存，请先处理待选项。' : ''
}

function remove() {
  const message = workspace.remove(draft.value.recordId)
  if (message) {
    error.value = message
    confirm.value = false
    return
  }
  workspace.discardDraft(draft.value.recordId)
  emit('close')
}

function saveAsNew() {
  const next = workspace.detachDraft(draft.value)
  draft.value = next
  resumedAsNew.value = true
  confirm.value = false
  error.value = ''
  notice.value = '已转为新记录草稿，保存后会新增一条记录。'
  persistDraft(next)
}
</script>

<template>
  <div class="edit-layer" @keydown.esc="$emit('close')">
    <section ref="dialog" class="edit-sheet" role="dialog" aria-modal="true" aria-labelledby="editor-heading">
      <div class="editor-title"><h2 id="editor-heading">{{ source.id && !resumedAsNew ? '编辑记录' : '新增记录' }}</h2><AppButton @click="$emit('close')">关闭</AppButton></div>
      <p v-if="recovered && !blocked" class="draft-note" role="status">已恢复本标签页中断前未保存的草稿<template v-if="conflicts.length">，有 {{ conflicts.length }} 项待选择</template>。</p>
      <p v-if="!blocked && conflicts.length && !recovered" class="draft-note" role="status">其他改动已保存；同一项在另一页改出了不同取值，请先选择。</p>
      <p v-if="blocked" class="feedback" role="alert">原记录已在其他标签页删除，草稿仍可查看，但保存不会恢复该记录。</p>
      <form class="form-grid" novalidate @submit.prevent="submit">
        <label class="field"><span>记录名称</span><input :value="draft.values.name" :disabled="formDisabled" @input="text('name', $event)" /></label>
        <label class="field"><span>记录分组</span><input :value="draft.values.group" :disabled="formDisabled" @input="text('group', $event)" /></label>
        <div class="form-grid compact"><FieldInput v-for="field in fields" :key="field.key" :field="field"
          :value="draft.values.values[field.key] ?? ''" @change="update(('values.' + field.key) as DraftRef, $event)" /></div>
        <label class="field"><span>备注</span><textarea :value="draft.values.note" :disabled="formDisabled" rows="2" @input="text('note', $event)" /></label>
        <section v-if="conflicts.length" class="conflicts" :role="recovered ? 'status' : 'alert'" aria-label="待选择的改动">
          <h3>同一项改出了不同取值，请选择</h3>
          <p class="conflict-hint">选定前，已保存记录继续沿用已保存值。</p>
          <div v-for="conflict in conflicts" :key="conflict.ref" class="conflict-row">
            <strong>{{ conflict.label }}</strong>
            <div class="conflict-values">
              <button type="button" class="conflict-choice" :data-testid="'choose-saved-' + conflict.ref" @click="choice(conflict.ref, 'saved')">
                <small>已保存</small><span>{{ conflict.saved === '' ? '（空）' : conflict.saved }}</span>
              </button>
              <button type="button" class="conflict-choice" :data-testid="'choose-mine-' + conflict.ref" @click="choice(conflict.ref, 'mine')">
                <small>我的草稿</small><span>{{ conflict.mine === '' ? '（空）' : conflict.mine }}</span>
              </button>
            </div>
          </div>
        </section>
        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
        <p v-if="notice" class="draft-note" role="status">{{ notice }}</p>
        <div class="actions action-row">
          <AppButton primary type="submit">保存记录</AppButton>
          <AppButton v-if="blocked" @click="saveAsNew">另存为新记录</AppButton>
          <AppButton v-else-if="source.id" @click="confirm ? remove() : (confirm = true)">{{ confirm ? '确认删除' : '删除记录' }}</AppButton>
        </div>
        <p v-if="!blocked && dirtyCount && (source.id || touched)" class="field-hint"><small>未保存改动 {{ dirtyCount }} 项；本标签页中断后可恢复，不会覆盖其他页已保存的取值。</small></p>
      </form>
    </section>
  </div>
</template>
