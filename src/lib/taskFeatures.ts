import type { Group, GroupItem, Task, TimeEntry } from './types'

export const fieldTypes = { text: 'Текст', number: 'Число', date: 'Дата', list: 'Список', flag: 'Да / нет' } as const
export type FieldKind = keyof typeof fieldTypes
export interface FieldOption { id: string; label: string; hidden?: boolean }
export interface TaskField { id: string; name: string; kind: FieldKind; options: FieldOption[]; in_report: boolean; archived: boolean }
export interface Metric { id: string; name: string; description: string; unit: string; archived: boolean }
export interface FieldValue { task_id: string; field_id: string; value: string; updated_at: string }
export interface KpiResult { plan: number | null; actual: number | null; completed: boolean | null }
export interface KpiValue extends KpiResult { task_id: string; metric_id: string; updated_at: string }
export interface TaskFeatures { fields: TaskField[]; metrics: Metric[]; values: FieldValue[]; results: KpiValue[] }
export const emptyKpi: KpiResult = { plan: null, actual: null, completed: null }

export const kpiStatuses = {
  done: { value: true, label: 'Выполнен', tone: 'success' },
  empty: { value: null, label: 'Не заполнено', tone: 'neutral' },
  missed: { value: false, label: 'Не выполнен', tone: 'danger' },
} as const

export function taskUsesKpi(task: Pick<Task, 'kpi_applies'|'parent_id'>) {
  return task.kpi_applies ?? !task.parent_id
}
const decimals = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 16 })
export function quantity(value: number | null) {
  return value == null ? '—' : decimals.format(value)
}
export function displayField(field: TaskField, raw: string) {
  switch (field.kind) {
    case 'list': return field.options.find(o => o.id === raw)?.label ?? 'Вариант из архива'
    case 'flag': return raw === 'true' ? 'Да' : 'Нет'
    case 'date': return raw.split('-').reverse().join('.')
    case 'number': return quantity(Number(raw))
    default: return raw
  }
}
export function parseQuantity(input: string): number | null | undefined {
  const clean = input.trim().replace(',', '.')
  if (!clean) return null
  const n = Number(clean)
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(clean) && Number.isFinite(n) ? n : undefined
}
export interface TaskResultRow {
  taskId: string; headId: string; taskName: string; project: string
  fields: { name: string; value: string }[]
  metrics: (KpiResult & { name: string; unit: string; recorded: boolean })[]
}
export function resultStatus(metric: TaskResultRow['metrics'][number]) {
  // В старых снимках отчётов незаполненная метрика записана как false без строки результата.
  if (!metric.recorded || metric.completed == null) return kpiStatuses.empty
  return metric.completed ? kpiStatuses.done : kpiStatuses.missed
}
function localDay(iso: string) {
  const d = new Date(iso)
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}

/** Текущее состояние задач с учётом времени, закрытием или изменением показателей за период. */
export function projectResults(features: TaskFeatures, enabled: boolean, tasks: Task[], groups: Group[], items: GroupItem[],
  entries: Pick<TimeEntry,'task_id'|'effective_date'>[], closedIds: string[], from: string, to: string): TaskResultRow[] {
  const visibleFields = features.fields.filter(f => f.in_report && !f.archived)
  const metrics = enabled ? features.metrics.filter(m => !m.archived) : []
  if (!visibleFields.length && !metrics.length) return []
  const inPeriod = (day: string | null | undefined) => !!day && day >= from && day <= to
  const taskMap = new Map(tasks.map(t => [t.id, t]))
  const itemMap = new Map(items.map(item => [item.id, item]))
  const projectGroup = groups.find(g => g.legacy === 'project') ?? groups.find(g => g.item_name.toLowerCase() === 'проект') ?? groups.find(g => g.show_in_list)
  const active = new Set(closedIds)
  for (const e of entries) if (inPeriod(e.effective_date)) active.add(e.task_id)
  const fieldIds = new Set(visibleFields.map(f => f.id))
  const metricIds = new Set(metrics.map(m => m.id))
  const fieldValues = new Map<string, Map<string, FieldValue>>()
  const metricValues = new Map<string, Map<string, KpiValue>>()
  function index<T>(map: Map<string,Map<string,T>>, task: string, id: string, value: T) {
    const row = map.get(task) ?? new Map<string,T>()
    row.set(id,value)
    map.set(task,row)
  }
  for (const v of features.values) {
    if (!fieldIds.has(v.field_id)) continue
    index(fieldValues,v.task_id,v.field_id,v)
    if (inPeriod(localDay(v.updated_at))) active.add(v.task_id)
  }
  for (const v of features.results) {
    const task = taskMap.get(v.task_id)
    if (!task || !taskUsesKpi(task) || !metricIds.has(v.metric_id)) continue
    index(metricValues,v.task_id,v.metric_id,v)
    if (inPeriod(localDay(v.updated_at))) active.add(v.task_id)
  }
  for (const t of tasks) {
    if ([t.plan_date,t.start_date,t.end_date,localDay(t.created_at)].some(inPeriod) ||
      (t.kpi_applies != null && inPeriod(localDay(t.updated_at)))) active.add(t.id)
  }
  for (const id of [...active]) {
    const parent = taskMap.get(id)?.parent_id
    if (parent) active.add(parent)
  }
  return tasks.filter(t => active.has(t.id)).flatMap(t => {
    const fields = visibleFields.flatMap(f => {
      const v = fieldValues.get(t.id)?.get(f.id)
      return v ? [{ name:f.name, value:displayField(f,v.value) }] : []
    })
    const results = taskUsesKpi(t) ? metrics.map(m => {
      const v = metricValues.get(t.id)?.get(m.id)
      return { name:m.name, unit:m.unit, recorded:!!v, plan:v?.plan??null, actual:v?.actual??null, completed:v?.completed??null }
    }) : []
    if (!fields.length && !results.length) return []
    const head = taskMap.get(t.parent_id ?? t.id) ?? t
    const project = head.item_ids.map(id => itemMap.get(id)).find(item => item && item.group_id === projectGroup?.id)?.name ?? 'Без проекта'
    return [{ taskId:t.id, headId:head.id, taskName:t.name, project, fields, metrics:results }]
  }).sort((a,b) => a.project.localeCompare(b.project,'ru') || a.taskName.localeCompare(b.taskName,'ru'))
}
