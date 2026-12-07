import { useState, type ReactNode } from 'react'
import {SprintTemplate} from './SprintTemplate'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useStored } from '../lib/workflowState'
import {useTasks} from '../lib/queries/tasks'
import {useStatuses} from '../lib/queries/statuses'
import {useGroups,useGroupItems} from '../lib/queries/groups'
import {useWorkspaces} from '../lib/workspace'
import {useCalendarSources} from '../lib/queries/calendar'
import {useAttachments} from '../lib/queries/attachments'
import {supabase} from '../lib/supabaseClient'
import {useQuery} from '@tanstack/react-query'
import {useToast,describeError} from '../lib/Toast'
import { activeWorkspaceId } from '../lib/workspace'
import {PLAN_LIMITS} from '../lib/limits'
import {PLAN_NAME} from '../lib/plans'
import {formatHoursMinutes} from '../lib/time'
import { parseQuick } from '../lib/reviewLogic'
import type {Task} from '../lib/types'

export function Panel({title,children,id}:{title:string;children:ReactNode;id:number}){
 return <details className="review-panel" data-feature={id}><summary>{title}</summary><div>{children}</div></details>
}
const fmt=formatHoursMinutes
function fact(t:Task,tasks:Task[]){return t.fact_hours+tasks.filter(x=>x.parent_id===t.id).reduce((a,c)=>a+c.fact_hours,0)}
type Parsed = NonNullable<ReturnType<typeof parseQuick>>
export function QuickEntry({text,apply}:{text:string;apply:(v:Parsed)=>void}){
 const parsed=parseQuick(text)
 return parsed ? <QuickTokens key={text} parsed={parsed} apply={apply}/> : null
}
function QuickTokens({parsed,apply}:{parsed:Parsed;apply:(v:Parsed)=>void}){
 const [date,setDate]=useState(parsed.date)
 const [hours,setHours]=useState(parsed.hours)
 if(!date&&!hours)return null
 return <div data-feature="12" className="review-tokens">
   {date&&<button type="button" aria-label="Исключить дату" onClick={()=>setDate(undefined)}>{new Date(date+'T12:00:00').toLocaleDateString('ru',{weekday:'short',day:'numeric',month:'short'})} ×</button>}
   {hours&&<button type="button" aria-label="Исключить длительность" onClick={()=>setHours(undefined)}>{fmt(hours)} ×</button>}
   <button type="button" className="review-link" onClick={()=>apply({...parsed,date,hours})}>Применить</button>
 </div>
}
export function Overdue({tasks}:{tasks:Task[]}){
 const [selected,set]=useState<string[]>([]),[date,setDate]=useState(''),[picking,pick]=useState(false),q=useQueryClient(),{showError}=useToast(),[busy,setBusy]=useState(false),{data:items=[]}=useGroupItems()
 const chosen=tasks.filter(t=>selected.includes(t.id))
 const common=items.filter(i=>chosen.length>0&&chosen.every(t=>t.item_ids.includes(i.id))).map(i=>i.name)
 return <Panel id={3} title="Перенести несколько">
 {tasks.map(t=><label key={t.id}><input type="checkbox" checked={selected.includes(t.id)} onChange={e=>set(e.target.checked?[...selected,t.id]:selected.filter(i=>i!==t.id))}/>{t.name}</label>)}
 {!!chosen.length&&<p>{chosen.length===2?'Обе задачи':'Выбрано · '+chosen.length}{common.length?' · '+common.join(' · '):''}</p>}
 {!picking?<button disabled={!chosen.length} onClick={()=>pick(true)}>Выбрать новый срок</button>:<><input type="date" aria-label="Новый срок" value={date} onChange={e=>setDate(e.target.value)}/><button disabled={busy||!date||!selected.length} onClick={async()=>{setBusy(true);try{const {error}=await supabase.from('tasks').update({end_date:date}).eq('workspace_id',activeWorkspaceId()).in('id',chosen.map(t=>t.id));if(error)throw error;set([]);pick(false);setDate('');await q.invalidateQueries({queryKey:['tasks']});await q.invalidateQueries({queryKey:['task']})}catch(e){showError(describeError(e))}finally{setBusy(false)}}}>Перенести · {chosen.length}</button></>}
 </Panel>
}
export function Filters<T>({value,summary,apply}:{value:T;summary:string;apply:(v:T)=>void}){const [name,set]=useState(''),[saved,save]=useStored<{name:string;value:T}[]>('filters',[])
return <Panel id={7} title="Мои фильтры"><div className="review-tokens">{summary.split(" · ").map((label,i)=><span key={i}>{label}</span>)}</div><input value={name} onChange={e=>set(e.target.value)} placeholder="Название набора"/><button disabled={!name.trim()} onClick={()=>{save([...saved.filter(s=>s.name!==name.trim()),{name:name.trim(),value}]);set('')}}>Сохранить текущие условия</button>{saved.map(s=><div key={s.name}><button onClick={()=>apply(s.value)}>{s.name}</button> <button aria-label={'Удалить '+s.name} onClick={()=>save(saved.filter(x=>x!==s))}>×</button></div>)}</Panel>}
export function Limits(){const {data:statuses=[]}=useStatuses(),{data:tasks=[]}=useTasks();const [limits,set]=useStored<Record<string,number>>('limits',{});return <Panel id={8} title="Лимиты этапов">{statuses.filter(s=>!s.is_final).map(s=>{const n=tasks.filter(t=>!t.parent_id&&t.status_id===s.id).length;return <label key={s.id}>{s.label} · {n} задач {limits[s.id]&&n>limits[s.id]?' · Сверх лимита · '+(n-limits[s.id]):''}{limits[s.id]>0&&<meter min={0} max={Math.max(n,limits[s.id])} value={n} aria-label="Загрузка этапа"/>}<input aria-label={'Лимит '+s.label} placeholder="Без лимита" type="number" min="1" key={String(limits[s.id]??'')} defaultValue={limits[s.id]||''} onBlur={e=>set({...limits,[s.id]:Math.max(0,Number(e.target.value))})}/></label>})}</Panel>}
export function SprintComparison({task,total}:{task:Task;total:number}){const {data:ts=[]}=useTasks(),[peer,setPeer]=useState('')
const related=new Set<string>([task.id]);let previous=0;while(previous!==related.size){previous=related.size;for(const t of ts){if(t.parent_id||!t.duplicated_from)continue;if(related.has(t.id))related.add(t.duplicated_from);if(related.has(t.duplicated_from))related.add(t.id)}}
const candidates=ts.filter(t=>!t.parent_id&&t.id!==task.id&&related.has(t.id)).sort((a,b)=>Number(b.id===task.duplicated_from)-Number(a.id===task.duplicated_from)||String(b.created_at).localeCompare(String(a.created_at))),other=candidates.find(t=>t.id===peer)??candidates[0]
return !task.parent_id?<Panel id={11} title="Сравнить спринты">{other?<><select aria-label="Спринт для сравнения" value={other.id} onChange={e=>setPeer(e.target.value)}>{candidates.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select><table className="sprint-table"><thead><tr><th></th><th>{other.name}</th><th>{task.name}</th></tr></thead><tbody>
<tr><th>План</th><td>{fmt(other.planned_hours)}</td><td>{fmt(task.planned_hours)}</td></tr>
<tr><th>Факт</th><td>{fmt(fact(other,ts))}</td><td>{fmt(total)}</td></tr>
<tr><th>Срок</th><td>{other.end_date||'—'}</td><td>{task.end_date||'—'}</td></tr></tbody></table></>:<p>Связанных спринтов пока нет.</p>}</Panel>:null}
export function SprintTools({task}:{task:Task}){const [files,setFiles]=useStored<string[]>('files.'+task.id,[])
const {data:filesOfTask=[]}=useAttachments({taskIds:[task.id]});return <div className="review-stack">

{filesOfTask.length>0&&<Panel id={17} title="Вложения для отчёта">{filesOfTask.map(f=><label key={f.id}><input type="checkbox" checked={files.includes(f.id)} onChange={e=>setFiles(e.target.checked?[...files,f.id]:files.filter(i=>i!==f.id))}/>{f.name} · {files.includes(f.id)?'Результат':'Исходник'}</label>)}</Panel>}
{!task.parent_id&&<SprintTemplate task={task}/>}</div>}
export function Structure(){const {data:tasks=[]}=useTasks(),{data:groups=[]}=useGroups(),{data:items=[]}=useGroupItems();const ts=tasks.filter(t=>!t.parent_id),[id,set]=useState(''),t=ts.find(t=>t.id===id)||ts[0];return t?<Panel id={31} title="Проверить структуру на задаче"><select aria-label="Пример задачи" value={t.id} onChange={e=>set(e.target.value)}>{ts.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>{groups.map(g=><p key={g.id}>{g.name}{g.required?" *":""} · {items.filter(i=>i.group_id===g.id&&t.item_ids.includes(i.id)).map(i=>i.name).join(', ')||'не заполнено'}</p>)}<small>{groups.length===2&&groups.every(g=>g.required)?'Оба поля обязательны':'Обязательных полей · '+groups.filter(g=>g.required).length}</small></Panel>:null}
export function Brief({id}:{id:string}){const {data:tasks=[]}=useTasks(),{data:statuses=[]}=useStatuses();const ts=tasks.filter(t=>!t.parent_id&&t.item_ids.includes(id)),final=statuses.filter(s=>s.is_final).map(s=>s.id);return <Panel id={33} title="Перед встречей"><p>Открытых задач · {ts.filter(t=>!final.includes(t.status_id??"")).length}</p><p>Всего учтено · {fmt(ts.reduce((s,t)=>s+fact(t,tasks),0))}</p><Link to={'/dashboard?mode=client&client='+id}>Открыть отчёт клиента →</Link></Panel>}
export function Usage(){const {data:spaces=[]}=useWorkspaces(),{data:calendars=[]}=useCalendarSources();const {data:fileCount}=useQuery({queryKey:['attachment-count',activeWorkspaceId()],queryFn:async()=>{const {count,error}=await supabase.from('attachments').select('id',{head:true,count:'exact'});if(error)throw error;return count}});return <Panel id={43} title="Что я использую"><p>Пространства · {spaces.length}</p><p>Календари · {calendars.length}</p><p>Прикреплённые файлы · {fileCount??'…'}</p><details><summary>Сравнить тарифы</summary><div className="review-cols">{(['free','plus','pro'] as const).map(plan=>{const l=PLAN_LIMITS[plan];return <div key={plan}><b>{PLAN_NAME[plan]}</b><p>Пространства · {l.workspaces??'без лимита'}</p><p>Google Календарь · {l.gcal?'есть':'нет'}</p><p>Файл · до {l.file_mb} МБ</p></div>})}</div></details></Panel>}
export function Density(){const {data:ts=[]}=useTasks();const t=ts.find(t=>!t.parent_id);return t?<Panel id={63} title="Пример плотности списка">{['Компактная','Обычная'].map((l,i)=><div key={l} style={{paddingBlock:i?14:5,borderBottom:'1px solid var(--border)'}}><small>{l}</small><p>{t.name} · {fmt(fact(t,ts))} / {fmt(t.planned_hours)}</p></div>)}</Panel>:null}
export function AcceptanceCriteria({task,readOnly=false}:{task:Task;readOnly?:boolean}){
  const [step,setStep]=useState('')
  const [checks,setChecks]=useStored<{text:string;done:boolean}[]>('check.'+task.id,[],task.workspace_id)
  return <Panel id={18} title={'Условия готовности · '+checks.filter(c=>c.done).length+'/'+checks.length}>
    {checks.map((c,i)=><label key={i}><input type="checkbox" disabled={readOnly} checked={c.done} onChange={e=>setChecks(checks.map((v,j)=>j===i?{...v,done:e.target.checked}:v))}/>{c.text}
      {!readOnly && <button aria-label="Удалить критерий" onClick={()=>setChecks(checks.filter((_,j)=>j!==i))}>×</button>}</label>)}
    {!readOnly && <><input value={step} onChange={e=>setStep(e.target.value)} placeholder="Новый критерий"/>
      <button disabled={!step.trim()} onClick={()=>{setChecks([...checks,{text:step.trim(),done:false}]);setStep('')}}>Добавить критерий</button></>}
  </Panel>
}

export function StageLoad({id,edit}:{id:string;edit?:()=>void}){
 const [limits]=useStored<Record<string,number>>('limits',{}); const {data:tasks=[]}=useTasks(); const limit=limits[id]
 if(!limit)return null
 const count=tasks.filter(t=>!t.parent_id&&t.status_id===id).length
 return <div className="stage-load" data-stage-load={id}>
   <small>{count} / {limit} задач</small><meter aria-label="Загрузка этапа" value={count} min={0} max={Math.max(count,limit)}/>
   {count>limit&&<strong>Сверх лимита · {count-limit}</strong>}
   {edit&&<button type="button" onClick={edit}>Изменить лимит</button>}
 </div>
}
