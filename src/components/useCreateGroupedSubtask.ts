import { useRef, useState } from 'react'
import { useCreateTask } from '../lib/queries/tasks'
import { putSubtaskBlock } from '../lib/subtaskView'
import { describeError, useToast } from '../lib/Toast'
import type { Task } from '../lib/types'
import type { SprintBlocks } from './useSprintBlocks'

/** После успешной вставки повторное сохранение состава не должно создавать вторую задачу. */
export function useCreateGroupedSubtask(parent: Task, store: SprintBlocks) {
  const create = useCreateTask()
  const { showError } = useToast()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  async function add(name: string, blockKey: string, onCreated: (task: Task, assigned: string) => void) {
    if (!name.trim() || lock.current) return
    const block = store.definitions.find(b => b.key === blockKey)
    if (blockKey && (!block || !store.ready)) {
      showError('Обновите выбор блока перед добавлением.')
      return
    }
    lock.current = true
    setBusy(true)
    try {
      const task = await create.mutateAsync({ parent_id: parent.id, name: name.trim(), planned_hours: 0, status_id: null, start_date: null, end_date: null })
      let assigned = ''
      if (block) {
        const next = putSubtaskBlock(store.definitions, { ...block, taskIds: [...block.taskIds, task.id] })
        if (await store.save(next, store.revision)) assigned = block.key
        else showError('Подзадача создана. Проверьте её блок через «Изменить блок».')
      }
      onCreated(task, assigned)
    } catch (error) { showError(describeError(error)) }
    finally { lock.current = false; setBusy(false) }
  }
  return { add, busy }
}
