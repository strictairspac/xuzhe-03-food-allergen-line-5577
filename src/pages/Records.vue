<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta, rowTime } from '../core/workspace'
import { groupNames, matchingRecords } from '../core/records'
import { emptyRecord } from '../core/validation'
import type { Item } from '../core/types'
import { fields } from '../domain/records'
import { draftChanges, draftPending, draftStatusLabel, loadDraft, listDrafts, tabId } from '../core/drafts'
import type { Draft } from '../core/drafts'
import { draftRevision } from '../core/draftBus'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead.vue'
import RecordTable from '../components/RecordTable.vue'
import RecordEditor from '../components/RecordEditor.vue'

const app = useWorkspace()
const query = ref('')
const group = ref('')
const edited = ref<Item>()
const resumed = ref<Draft>()
const detached = ref(false)
const editable = computed(() => app.state.role === 'operator')
const visible = computed(() => matchingRecords(app.state.items, query.value, group.value))
const key = computed(() => edited.value ? (edited.value.id || resumed.value?.recordId || 'new') : '')

const drafts = computed(() => {
  void draftRevision.value
  return listDrafts(tabId()).filter(entry => draftPending(entry.draft, app.state.items))
})

function edit(item: Item) {
  const draft = item.id ? loadDraft(item.id) : undefined
  detached.value = false
  resumed.value = draft && draftPending(draft, app.state.items) ? draft : undefined
  edited.value = item
}

function resume(draft: Draft) {
  const item = app.state.items.find(row => row.id === draft.recordId)
  detached.value = !draft.base
  resumed.value = draft
  edited.value = item ?? { ...draft.values, id: draft.recordId }
}

function close() {
  edited.value = undefined
  resumed.value = undefined
  detached.value = false
}

function discard(draft: Draft) {
  workspace.discardDraft(draft.recordId)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[1]" hint="筛选本批资料。演算可直接引用这里的记录。">
      <AppButton v-if="editable" primary @click="edit(emptyRecord(fields))">新增记录</AppButton>
    </SectionHead>
    <section v-if="editable && drafts.length && !edited" class="panel draft-panel" aria-label="未保存草稿">
      <h2>本标签页未保存的草稿</h2>
      <p>保存中断或尚未保存的改动会留在这里，可恢复后继续，不会重复写入已保存记录。</p>
      <ul class="draft-list">
        <li v-for="entry in drafts" :key="entry.key">
          <div><strong>{{ entry.draft.values.name || '未命名记录' }}</strong>
            <small>{{ draftStatusLabel(entry.draft, app.state.items) }} · {{ rowTime(entry.draft.updatedAt) }} · {{ draftChanges(entry.draft, app.state.items, fields).length }} 项改动</small>
          </div>
          <div class="actions"><AppButton class="small-button" @click="resume(entry.draft)">恢复草稿</AppButton>
            <AppButton class="small-button" @click="discard(entry.draft)">丢弃草稿</AppButton></div>
        </li>
      </ul>
    </section>
    <section class="panel">
      <div class="filters">
        <label class="field"><span>搜索记录</span><input v-model="query" type="search" placeholder="名称、分组、备注或字段值" /></label>
        <label class="field"><span>分组</span><select v-model="group"><option value="">全部分组</option>
          <option v-for="name in groupNames(app.state.items)" :key="name">{{ name }}</option></select>
        </label>
        <small>{{ visible.length }} / {{ app.state.items.length }} 条</small>
      </div>
      <RecordTable :items="visible" :fields="fields" :editable="editable" @edit="edit" />
    </section>
    <RecordEditor v-if="edited && editable" :key="key" :source="edited" :resume="resumed" :detached="detached" @close="close" />
  </main>
</template>
