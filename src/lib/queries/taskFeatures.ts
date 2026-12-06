import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import { describeError, useToast } from '../Toast'
import type { FieldValue, KpiResult, KpiValue, Metric, TaskFeatures, TaskField } from '../taskFeatures'

const size = 750
async function readAll<T>(table: string, columns: string, workspace: string, order: string[], task?: string) {
  const rows: T[] = []
  for (let offset=0; ; offset+=size) {
    let q = supabase.from(table).select(columns).eq('workspace_id',workspace)
    if (task) q = q.eq('task_id',task)
    for (const key of order) q = q.order(key)
    const {data,error} = await q.range(offset,offset+size-1)
    if (error) throw error
    rows.push(...(data as T[]))
    if (data.length < size) return rows
  }
}
export async function fetchTaskFeatures(workspace: string, task?: string): Promise<TaskFeatures> {
  const [fields,metrics,values,results] = await Promise.all([
    readAll<TaskField>('task_fields','id,name,kind,options,in_report,archived',workspace,['created_at','id']),
    readAll<Metric>('kpi_metrics','id,name,description,unit,archived',workspace,['created_at','id']),
    readAll<FieldValue>('task_field_values','task_id,field_id,value,updated_at',workspace,['task_id','field_id'],task),
    readAll<KpiValue>('task_kpi_values','task_id,metric_id,plan,actual,completed,updated_at',workspace,['task_id','metric_id'],task),
  ])
  return {fields,metrics,values,results}
}
export function useTaskFeatures(workspace?: string, task?: string) {
  return useQuery({queryKey:['task_features',workspace,task], enabled:!!workspace, queryFn:()=>fetchTaskFeatures(workspace!,task)})
}
type Action =
  | {type:'field'; definition:TaskField}
  | {type:'metric'; definition:Metric}
  | {type:'value'; task:string; field:string; value:string|null}
  | {type:'result'; task:string; metric:string; result:Partial<KpiResult>}
export function useSaveFeature(workspace: string, metricScope?: string) {
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    scope: metricScope ? {id: 'task-kpi:' + metricScope} : undefined,
    mutationFn: async (action: Action) => {
      let result
      switch (action.type) {
        case 'field':
        case 'metric':
          result = await supabase.from(action.type==='field'?'task_fields':'kpi_metrics').upsert({workspace_id:workspace,...action.definition},{onConflict:'id'})
          break
        case 'value':
          result = action.value === null
            ? await supabase.from('task_field_values').delete().eq('workspace_id',workspace).eq('task_id',action.task).eq('field_id',action.field)
            : await supabase.from('task_field_values').upsert({workspace_id:workspace,task_id:action.task,field_id:action.field,value:action.value},{onConflict:'task_id,field_id'})
          break
        case 'result':
          result = await supabase.from('task_kpi_values').upsert({workspace_id:workspace,task_id:action.task,metric_id:action.metric,...action.result},{onConflict:'task_id,metric_id'})
      }
      if (result.error) {
        if (result.error.code==='23505') throw new Error('В этом пространстве уже есть такое название')
        throw result.error
      }
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({queryKey:['task_features',workspace]}),qc.invalidateQueries({queryKey:['report_raw',workspace]})])
    },
    onError: (e:unknown) => toast.showError(describeError(e)),
  })
}
