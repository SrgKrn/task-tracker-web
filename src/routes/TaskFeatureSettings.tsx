import { useState } from 'react'
import { ChevronRight, Close, Plus } from '../components/Icon'
import { Button, fieldClass, ListGroup, Overline, Sheet, SheetActions, Switch } from '../components/ui'
import { SettingsPage } from './Settings'
import { useActiveWorkspace, useUpdateActiveWorkspace } from '../lib/workspace'
import { useTaskFeatures, useSaveFeature } from '../lib/queries/taskFeatures'
import { describeError, useToast } from '../lib/Toast'
import { fieldTypes, type TaskField, type Metric, type FieldKind } from '../lib/taskFeatures'

const labelStyle = 'flex min-w-0 flex-col gap-1.5 text-sm font-medium text-text'
const emptyOption = () => ({ id: crypto.randomUUID(), label: '' })
function newField(): TaskField {
  return { id:crypto.randomUUID(), name:'', kind:'text', options:[], in_report:false, archived:false }
}
function newMetric(): Metric {
  return { id:crypto.randomUUID(), name:'', description:'', unit:'', archived:false }
}

function FieldEditor({field,exists,used,workspace,close}:{field:TaskField;exists:boolean;used:boolean;workspace:string;close:()=>void}) {
  const [draft,setDraft] = useState(field)
  const [error,setError] = useState('')
  const save = useSaveFeature(workspace)
  function submit() {
    const name = draft.name.trim()
    const options = draft.kind === 'list' ? draft.options.map(o=>({...o,label:o.label.trim()})) : []
    const active = options.filter(o=>!o.hidden)
    if (!name) return setError('Введите название поля')
    if (draft.kind==='list' && (!active.length || active.some(o=>!o.label))) return setError('Заполните варианты списка')
    if (new Set(active.map(o=>o.label.toLocaleLowerCase('ru'))).size !== active.length) return setError('Названия вариантов должны различаться')
    save.mutate({type:'field',definition:{...draft,name,options}},{onSuccess:close})
  }
  return <Sheet open onClose={close} title={exists?'Редактировать поле':'Новое поле'}>
    <label className={labelStyle}>Название поля
      <input className={fieldClass} value={draft.name} maxLength={100} placeholder="Например, формат оффера" onChange={e=>setDraft({...draft,name:e.target.value})}/>
    </label>
    <label className={labelStyle}>Тип поля
      <select className={fieldClass} value={draft.kind} disabled={used} onChange={e=>{
        const kind=e.target.value as FieldKind
        setDraft({...draft,kind,options:kind==='list'&&!draft.options.length?[emptyOption()]:draft.options})
      }}>{Object.entries(fieldTypes).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>
      {used && <span className="text-xs font-normal text-text-secondary">Тип закреплён за сохранёнными значениями.</span>}
    </label>
    {draft.kind==='list' && <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium text-text">Варианты списка</legend>
      {draft.options.filter(o=>!o.hidden).map((option,i)=><div key={option.id} className="flex items-center gap-2">
        <input aria-label={`Вариант ${i+1}`} placeholder={`Вариант ${i+1}`} maxLength={100}
          className={fieldClass+' min-w-0 flex-1'} value={option.label}
          onChange={e=>setDraft({...draft,options:draft.options.map(o=>o.id===option.id?{...o,label:e.target.value}:o)})}/>
        <Button type="button" variant="ghost" aria-label={`Убрать вариант ${i+1}`} onClick={()=>setDraft({...draft,options:
          field.options.some(o=>o.id===option.id) ? draft.options.map(o=>o.id===option.id?{...o,hidden:true}:o) : draft.options.filter(o=>o.id!==option.id)})}><Close size={16}/></Button>
      </div>)}
      <Button className="self-start" onClick={()=>setDraft({...draft,options:[...draft.options,emptyOption()]})}><Plus size={15}/>Добавить вариант</Button>
    </fieldset>}
    <div className="flex min-h-12 items-center justify-between gap-3 border-t border-divider py-2">
      <span className="text-base text-text">Показывать в сводке</span>
      <Switch on={draft.in_report} onChange={v=>setDraft({...draft,in_report:v})} ariaLabel="Показывать в сводке"/>
    </div>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <SheetActions onCancel={close} onConfirm={submit} confirmLabel="Сохранить поле" confirmDisabled={save.isPending}/>
    {exists && <ArchiveButton archived={field.archived} disabled={save.isPending} onClick={()=>
      save.mutate({type:'field',definition:{...field,archived:!field.archived}},{onSuccess:close})}/>}
  </Sheet>
}

function MetricEditor({metric,exists,workspace,close}:{metric:Metric;exists:boolean;workspace:string;close:()=>void}) {
  const [draft,setDraft] = useState(metric)
  const [error,setError] = useState('')
  const save = useSaveFeature(workspace)
  function submit() {
    if (!draft.name.trim()) return setError('Введите название метрики')
    save.mutate({type:'metric',definition:{...draft,name:draft.name.trim(),description:draft.description.trim(),unit:draft.unit.trim()}},{onSuccess:close})
  }
  return <Sheet open onClose={close} title={exists?'Редактировать метрику':'Новая метрика'}>
    <label className={labelStyle}>Название метрики<input className={fieldClass} maxLength={100} value={draft.name} placeholder="Например, встречи с клиентом" onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
    <label className={labelStyle}>Единица измерения<input className={fieldClass} maxLength={20} value={draft.unit} placeholder="шт., %, BYN" onChange={e=>setDraft({...draft,unit:e.target.value})}/></label>
    <label className={labelStyle}>Условие выполнения<textarea className={fieldClass+' min-h-24 py-2'} maxLength={1500} value={draft.description} placeholder="Что должно произойти, чтобы засчитать KPI" onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
    {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
    <SheetActions onCancel={close} onConfirm={submit} confirmLabel="Сохранить метрику" confirmDisabled={save.isPending}/>
    {exists && <ArchiveButton archived={metric.archived} disabled={save.isPending} onClick={()=>
      save.mutate({type:'metric',definition:{...metric,archived:!metric.archived}},{onSuccess:close})}/>}
  </Sheet>
}

function ArchiveButton({archived,disabled,onClick}:{archived:boolean;disabled:boolean;onClick:()=>void}) {
  return <Button variant="ghost" className="self-center text-sm" disabled={disabled} onClick={onClick}>{archived?'Вернуть из архива':'Перенести в архив'}</Button>
}
function DefinitionList<T extends {id:string;name:string;archived:boolean}>({items,caption,edit,empty}:{items:T[];caption:(v:T)=>string;edit:(v:T)=>void;empty:string}) {
  const archived=items.filter(i=>i.archived), active=items.filter(i=>!i.archived)
  const row=(v:T)=><button type="button" key={v.id} onClick={()=>edit(v)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-surface-sunken">
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="break-words text-base font-medium text-text">{v.name}</span>
      <span className="text-sm text-text-secondary">{caption(v)}</span>
    </span><ChevronRight size={15} className="shrink-0 text-text-tertiary"/>
  </button>
  return <>{active.length ? <ListGroup>{active.map(row)}</ListGroup> : <p className="py-2 text-sm text-text-secondary">{empty}</p>}
    {archived.length>0 && <details className="mt-2"><summary className="cursor-pointer py-2 text-sm text-text-secondary">Архив · {archived.length}</summary><ListGroup>{archived.map(row)}</ListGroup></details>}
  </>
}
export function FieldsSettings() {
  const ws=useActiveWorkspace()
  const query=useTaskFeatures(ws?.id)
  const [editing,setEditing]=useState<TaskField|null>(null)
  return <SettingsPage title="Собственные поля">
    {ws && <Overline>{ws.name}</Overline>}
    <p className="mb-3 text-sm text-text-secondary">Поля появятся в свойствах задач этого пространства. Для каждого поля можно включить показ в сводке.</p>
    {query.isError && <p role="alert" className="text-danger-text">{describeError(query.error)}</p>}
    {query.data && <DefinitionList items={query.data.fields} edit={setEditing} empty="Своих полей пока нет."
      caption={f=>fieldTypes[f.kind]+(f.kind==='list'?' · '+f.options.filter(o=>!o.hidden).map(o=>o.label).join(', '):'')+' · '+(f.in_report?'В сводке':'Только в задаче')}/>}
    <Button variant="primary" className="mt-2 self-start" disabled={!query.data} onClick={()=>setEditing(newField())}><Plus size={16}/>Добавить поле</Button>
    {editing && ws && <FieldEditor field={editing} exists={!!query.data?.fields.some(f=>f.id===editing.id)} used={!!query.data?.values.some(v=>v.field_id===editing.id)} workspace={ws.id} close={()=>setEditing(null)}/>}
  </SettingsPage>
}
export function KpiSettings() {
  const ws=useActiveWorkspace()
  const update=useUpdateActiveWorkspace()
  const toast=useToast()
  const query=useTaskFeatures(ws?.id)
  const [editing,setEditing]=useState<Metric|null>(null)
  return <SettingsPage title="KPI">
    {ws && <Overline>{ws.name}</Overline>}
    <ListGroup><div className="flex min-h-16 items-center gap-3 px-3.5 py-3">
      <div className="min-w-0 flex-1"><div className="text-base font-medium text-text">Включить KPI</div>
      <p className="mt-1 text-sm text-text-secondary">В головной задаче появится вкладка KPI. Для подзадачи её можно включить отдельно.</p></div>
      <Switch on={!!ws?.kpi_enabled} disabled={!ws||update.isPending} ariaLabel="Включить KPI" onChange={kpi_enabled=>update.mutate({kpi_enabled},{onError:e=>toast.showError(describeError(e))})}/>
    </div></ListGroup>
    <h2 className="mt-5 text-md font-semibold text-text">Метрики</h2>
    {query.isError && <p role="alert" className="text-danger-text">{describeError(query.error)}</p>}
    {query.data && <DefinitionList items={query.data.metrics} edit={setEditing} empty="Добавьте первую метрику, чтобы задать план и факт в задаче." caption={m=>[m.unit,m.description||'Без условия выполнения'].filter(Boolean).join(' · ')}/>}
    <Button variant="primary" className="mt-2 self-start" disabled={!query.data} onClick={()=>setEditing(newMetric())}><Plus size={16}/>Добавить метрику</Button>
    {editing && ws && <MetricEditor metric={editing} exists={!!query.data?.metrics.some(m=>m.id===editing.id)} workspace={ws.id} close={()=>setEditing(null)}/>}
  </SettingsPage>
}
