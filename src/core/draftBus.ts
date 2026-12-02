import { shallowRef } from 'vue'

export const draftRevision = shallowRef(0)

export function bumpDrafts() {
  draftRevision.value++
}
