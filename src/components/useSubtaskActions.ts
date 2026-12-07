import { useMemo } from 'react'
import { useTaskStatuses } from '../lib/queries/statuses'
import { useUpdateTask } from '../lib/queries/tasks'
import { useActiveTimer, useStartTimer, useStopTimer } from '../lib/queries/timer'
import { describeError, useToast } from '../lib/Toast'
import {canEditTask,useNativeTasks} from '../lib/nativeTasks'
import type { Task } from '../lib/types'

export function useSubtaskActions() {
  const { data: statuses = [] } = useTaskStatuses()
  const {permissions,actor}=useNativeTasks()
  const { data: activeTimer } = useActiveTimer()
  const startTimer = useStartTimer()
  const stopTimer = useStopTimer()
  const updateTask = useUpdateTask()
  const { showError, showSuccess } = useToast()
  const onError = (error: unknown) => showError(describeError(error))

  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
  // «закрыть» ставит первый финальный статус. Если финальных нет вовсе,
  // закрывать нечем — кнопку не показываем, а не придумываем статус за пользователя
  const sorted = useMemo(()=>[...statuses].sort((a,b)=>a.sort_order-b.sort_order),[statuses])
  const finalFor=(task:Task)=>sorted.find(s=>s.workspace_id===task.workspace_id && s.is_final)

  function toggleDone(task: Task, isDone: boolean) {
    const finalStatus=finalFor(task)
    if (!finalStatus) return
    const previous = task.status_id
    const next = isDone ? null : finalStatus.id
    updateTask.mutate(
      { id: task.id, fields: { status_id: next } },
      {
        onError,
        onSuccess: () => {
          if (!next) return
          // закрытая подзадача больше не копит часы — как и перевод в финальный статус в карточке
          if (activeTimer?.task_id === task.id) stopTimer.mutate(undefined, { onError })
          showSuccess('Подзадача закрыта', {
            label: 'Вернуть',
            onAction: () => updateTask.mutate({ id: task.id, fields: { status_id: previous } }, { onError }),
          })
        },
      },
    )
  }

  function isDone(task: Task) {
    return !!(task.status_id && statusById.get(task.status_id)?.is_final)
  }
  function rowProps(task: Task) {
    return {
      task,
      status: task.status_id ? statusById.get(task.status_id) : undefined,
      activeTimer,
      canTrack: canEditTask(permissions.get(task.id),actor),
      canClose: canEditTask(permissions.get(task.id),actor) && !!finalFor(task),
      onStart: () => startTimer.mutate(task.id, { onError }),
      onStop: () => stopTimer.mutate(undefined, { onError }),
      onToggleDone: () => toggleDone(task, isDone(task)),
    }
  }
  return { activeTimer, isDone, rowProps }
}
