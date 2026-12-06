import {useState} from 'react'
import {Sheet, SheetActions} from '../components/ui'
import { useTasks } from '../lib/queries/tasks'
import { PicklistAdmin } from '../components/PicklistAdmin'
import { describeError, useToast } from '../lib/Toast'
import {
  useCreateStatus,
  useDeleteStatus,
  useReorderStatuses,
  useSetStatusFinal,
  useStatuses,
  useUpdateStatus,
} from '../lib/queries/statuses'

export function StatusesAdmin() {
  const { data: statuses = [], isLoading } = useStatuses()
  const {data:tasks=[]}=useTasks()
  const [pending,setPending]=useState<{id:string;label:string;value:boolean}|null>(null)
  const createStatus = useCreateStatus()
  const updateStatus = useUpdateStatus()
  const deleteStatus = useDeleteStatus()
  const reorderStatuses = useReorderStatuses()
  const setStatusFinal = useSetStatusFinal()
  const { showError } = useToast()
  const onError = (error: unknown) => showError(describeError(error))

  return (
    <>
      <PicklistAdmin
        title="Этапы"
        placeholder="Например: Не начато, В работе, Сдано"
        items={statuses}
        loading={isLoading}
        labelOf={(s) => s.label}
        onCreate={(name) => createStatus.mutate(name, { onError })}
        onUpdate={(id, name) => updateStatus.mutate({ id, name }, { onError })}
        onDelete={(id) => deleteStatus.mutate(id, { onError })}
        onReorder={(items) => reorderStatuses.mutate(items, { onError })}
        finalOf={(s) => s.is_final}
        onToggleFinal={(s,value)=>setPending({id:s.id,label:s.label,value})}
      />
      {pending&&<Sheet open onClose={()=>setPending(null)} title="Изменить этап?"><p data-feature="34">«{pending.label}» · {tasks.filter(t=>!t.parent_id&&t.status_id===pending.id).length} задач {pending.value?'перейдут в закрытые':'вернутся в активные'}.</p><SheetActions confirmLabel="Применить" onCancel={()=>setPending(null)} onConfirm={()=>{setStatusFinal.mutate({id:pending.id,isFinal:pending.value},{onError});setPending(null)}}/></Sheet>}
      <p className="page mx-auto max-w-lg px-5 text-sm leading-[1.5] text-text-secondary">
        «Финальный» этап закрывает задачу: её прячет переключатель «Без готовых», и она считается в
        закрытых в «Сводке». Цвет этапа зависит от порядка: первый — серо-синий, промежуточные — синие,
        финальный — зелёный.
      </p>
    </>
  )
}
