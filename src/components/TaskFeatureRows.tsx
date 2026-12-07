import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { switchWorkspace } from '../lib/workspace'
import { Check, ChevronDown, Pencil } from './Icon'
import { Button, Card, Sheet, SheetActions, Switch, fieldClass } from './ui'
import { useSaveFeature } from '../lib/queries/taskFeatures'
import { displayField, emptyKpi, kpiStatuses, parseQuantity, quantity, taskUsesKpi, type KpiResult, type Metric, type TaskFeatures, type TaskField } from '../lib/taskFeatures'
import type { Task } from '../lib/types'

function ValueEditor({field,initial,task,close}:{field:TaskField;initial:string;task:Task;close:()=>void}) {
  const [value,setValue]=useState(initial)
  const [error,setError]=useState('')
  const save=useSaveFeature(task.workspace_id)
  function submit(raw:string) {
    let v=field.kind==='text' ? raw : raw.trim()
    if (field.kind==='number' && v) {
      const n=parseQuantity(v)
      if (n==null) return setError('Введите число')
      v=String(n)
    }
    if (v===initial) return close()
    save.mutate({type:'value',task:task.id,field:field.id,value:v||null},{onSuccess:close})
  }
  const choices = field.kind==='list' ? field.options.filter(o=>!o.hidden || o.id===initial) :
    [{id:'true',label:'Да'},{id:'false',label:'Нет'}]
  return <Sheet open onClose={close} title={field.name}>
    {field.kind==='list'||field.kind==='flag' ? <div className="flex flex-col gap-1" role="group" aria-label={field.name}>
      {[{id:'',label:'Не задано'},...choices].map(o=><button type="button" key={o.id} aria-pressed={value===o.id} onClick={()=>setValue(o.id)}
        className={'flex min-h-11 items-center gap-2 rounded-sm px-3 text-left text-base '+(value===o.id?'bg-accent-soft text-accent-text':'text-text hover:bg-surface-sunken')}>
        <span className="min-w-0 flex-1 break-words">{o.label}</span>{value===o.id&&<Check size={16}/>}
      </button>)}
    </div> : <label className="flex flex-col gap-1.5 text-sm text-text-secondary">Значение поля
      {field.kind==='text'
        ? <textarea maxLength={2000} className={fieldClass+' min-h-24 py-2'} value={value} onChange={e=>setValue(e.target.value)}/>
        : <input className={fieldClass} type={field.kind==='date'?'date':'text'} inputMode={field.kind==='number'?'decimal':undefined} value={value} onChange={e=>setValue(e.target.value)}/>}
    </label>}
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <SheetActions onCancel={close} onConfirm={()=>submit(value)} confirmLabel="Сохранить значение" confirmDisabled={save.isPending}/>
    {initial && field.kind!=='list' && field.kind!=='flag' && <Button variant="ghost" disabled={save.isPending} onClick={()=>submit('')}>Очистить значение</Button>}
  </Sheet>
}

export function TaskFeatureRows({task,data,enabled,onApply,pending,readOnly=false}:{readOnly?:boolean;task:Task;data:TaskFeatures;enabled:boolean;onApply:(v:boolean)=>void;pending:boolean}) {
  const [editing,setEditing]=useState<TaskField|null>(null)
  const raw=(id:string)=>data.values.find(v=>v.task_id===task.id && v.field_id===id)?.value??''
  return <>
    {data.fields.filter(f=>!f.archived).map(f=><button key={f.id} type="button" disabled={readOnly} onClick={()=>setEditing(f)}
      className="flex min-h-12 w-full items-baseline gap-3 px-3 py-3 text-left text-base hover:bg-surface-sunken">
      <span className="min-w-0 max-w-[55%] shrink-0 wrap-anywhere text-text-secondary">{f.name}</span>
      <span className={'ml-auto min-w-0 whitespace-break-spaces wrap-anywhere '+(raw(f.id)?'text-text':'text-text-tertiary')}>{raw(f.id)?displayField(f,raw(f.id)):'Не задано'}</span>
      <ChevronDown size={14} className="shrink-0 text-text-tertiary"/>
    </button>)}
    {enabled && <div className="flex min-h-12 items-center justify-between gap-3 px-3">
      <span className="text-base text-text-secondary">Применять KPI</span><Switch on={taskUsesKpi(task)} disabled={readOnly||pending} ariaLabel="Применять KPI" onChange={onApply}/>
    </div>}
    {editing && <ValueEditor field={editing} initial={raw(editing.id)} task={task} close={()=>setEditing(null)}/>}
  </>
}

const statusTone = {
  success: 'bg-success-soft text-success-text',
  neutral: 'bg-surface-sunken text-text-secondary',
  danger: 'bg-danger-soft text-danger-text',
}

function MetricStatus({metric, value, onChange,readOnly=false}: {
  readOnly?:boolean
  metric: string
  value: KpiResult['completed']
  onChange: (value: KpiResult['completed']) => void
}) {
  const id = value === null ? 'empty' : value ? 'done' : 'missed'
  const status = kpiStatuses[id]
  return <div className="relative inline-flex min-h-11 shrink-0 items-center">
    <select disabled={readOnly} aria-label={'Статус KPI · '+metric} value={id}
      onChange={e=>onChange(kpiStatuses[e.currentTarget.value as keyof typeof kpiStatuses].value)}
      className="peer absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 text-md">
      {Object.entries(kpiStatuses).map(([key,choice])=><option key={key} value={key}>{choice.label}</option>)}
    </select>
    <span aria-hidden="true" className={'pointer-events-none inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent '+statusTone[status.tone]}>
      {status.label}<ChevronDown size={12}/>
    </span>
  </div>
}

function MetricValues({task,metric,initial:current,close}:{task:Task;metric:Metric;initial:KpiResult;close:()=>void}) {
  const [initial]=useState(current)
  const [plan,setPlan]=useState(initial.plan?.toString()??'')
  const [actual,setActual]=useState(initial.actual?.toString()??'')
  const [completed,setCompleted]=useState(initial.completed)
  const [error,setError]=useState('')
  const save=useSaveFeature(task.workspace_id, task.id + ':' + metric.id)
  function submit() {
    const p=parseQuantity(plan), a=parseQuantity(actual)
    if (p===undefined || a===undefined) return setError('В плане и факте можно указать число или оставить поле пустым')
    // Отправляем только изменённые свойства. Одновременная правка другого показателя сохранится.
    const delta:Partial<KpiResult>={}
    if (p!==initial.plan) delta.plan=p
    if (a!==initial.actual) delta.actual=a
    if (completed!==initial.completed) delta.completed=completed
    if (!Object.keys(delta).length) return close()
    save.mutate({type:'result',task:task.id,metric:metric.id,result:delta},{onSuccess:close})
  }
  return <Sheet open onClose={close} title={metric.name}>
    <div className="grid grid-cols-2 gap-3">
      <label className="flex min-w-0 flex-col gap-1 text-sm text-text-secondary">План{metric.unit && ' · '+metric.unit}
        <input aria-label="План KPI" type="text" inputMode="decimal" placeholder="—" className={fieldClass+' tabular'} value={plan} onChange={e=>setPlan(e.target.value)}/></label>
      <label className="flex min-w-0 flex-col gap-1 text-sm text-text-secondary">Факт{metric.unit && ' · '+metric.unit}
        <input aria-label="Факт KPI" type="text" inputMode="decimal" placeholder="—" className={fieldClass+' tabular'} value={actual} onChange={e=>setActual(e.target.value)}/></label>
    </div>
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm text-text-secondary">Статус</span>
      <MetricStatus metric={metric.name} value={completed} onChange={setCompleted}/>
    </div>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <SheetActions onCancel={close} onConfirm={submit} confirmLabel="Сохранить KPI" confirmDisabled={save.isPending}/>
  </Sheet>
}

function MetricCard({metric,result,task,readOnly}:{readOnly:boolean;metric:Metric;result:KpiResult;task:Task}) {
  const [help,setHelp]=useState(false)
  const [editing,setEditing]=useState(false)
  const [pending,setPending]=useState<KpiResult['completed'] | undefined>(undefined)
  const save=useSaveFeature(task.workspace_id, task.id + ':' + metric.id)
  const completed = pending === undefined ? result.completed : pending
  function chooseStatus(next: KpiResult['completed']) {
    setPending(next)
    save.mutate({type:'result',task:task.id,metric:metric.id,result:{completed:next}},{
      onSettled:()=>setPending(undefined),
    })
  }
  return <Card className="px-3 py-1.5">
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="flex min-h-7 items-center gap-0.5">
          <h3 className="min-w-0 wrap-anywhere text-base font-semibold leading-tight text-text">{metric.name}</h3>
          {metric.description && <button type="button" aria-label={'Условие выполнения · '+metric.name}
            aria-expanded={help} aria-controls={'condition-'+metric.id} onClick={()=>setHelp(!help)}
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-surface-sunken">
            <span aria-hidden className="flex size-4 items-center justify-center rounded-full border border-border-strong text-xs font-medium">?</span>
          </button>}
        </div>
        <button type="button" disabled={readOnly} aria-label={'Изменить план и факт · '+metric.name} title="Изменить план и факт"
          onClick={()=>setEditing(true)}
          className="flex min-h-7 max-w-full flex-wrap items-center gap-x-2.5 rounded-xs text-left text-sm text-text-secondary hover:bg-surface-sunken">
          {([['План',result.plan],['Факт',result.actual]] as const).map(([label,n])=>
            <span key={label} className="min-w-0 wrap-anywhere">{label} <span className="tabular font-medium text-text">{quantity(n)}{n!==null && metric.unit && ' '+metric.unit}</span></span>
          )}
          <Pencil size={12} className="shrink-0 text-text-tertiary"/>
        </button>
      </div>
      <MetricStatus readOnly={readOnly} metric={metric.name} value={completed} onChange={chooseStatus}/>
    </div>
    {help && <p id={'condition-'+metric.id} className="mt-1 whitespace-pre-wrap wrap-anywhere border-t border-divider py-2 text-sm text-text-secondary">{metric.description}</p>}
    {editing && <MetricValues task={task} metric={metric} initial={{...result,completed}} close={()=>setEditing(false)}/>}
  </Card>
}

export function TaskKpiPanel({task,data,readOnly=false,shared=false}:{task:Task;data:TaskFeatures;readOnly?:boolean;shared?:boolean}) {
  const queryClient=useQueryClient()
  const metrics=data.metrics.filter(m=>!m.archived)
  const all=new Map(data.results.filter(v=>v.task_id===task.id).map(v=>[v.metric_id,v]))
  const done=metrics.filter(m=>all.get(m.id)?.completed===true).length
  return <section aria-label="KPI задачи" className="flex flex-col gap-2 px-5 pb-6">
    <div className="flex items-baseline justify-between gap-3"><h2 className="text-md font-semibold text-text">Показатели</h2>
      {metrics.length>0&&<span className="tabular text-sm text-text-secondary">Выполнено {done} из {metrics.length}</span>}</div>
    {metrics.length>0 && <ul aria-label="Метрики" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-1.5">
      {metrics.map(m=><li key={m.id} className="min-w-0"><MetricCard readOnly={readOnly} metric={m} result={all.get(m.id)??emptyKpi} task={task}/></li>)}
    </ul>}
    {!metrics.length&&<p className="text-sm text-text-secondary">Добавьте метрику в настройках KPI, чтобы заполнить план и факт.</p>}
    {!shared && <Link to="/settings/kpi" onClick={()=>switchWorkspace(task.workspace_id,queryClient)}
      className="self-start py-2 text-sm font-medium text-accent-text">Настроить метрики</Link>}
  </section>
}
