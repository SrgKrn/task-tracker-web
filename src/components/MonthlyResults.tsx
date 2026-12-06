import { useState } from 'react'
import { Panel } from './ReviewTools'
import type {Task,TimeEntry,Attachment} from '../lib/types'
export type ResultLine={text:string;source:string;date:string;taskId:string}
export function sources(client:string,from:string,to:string,allTasks:Task[],entries:TimeEntry[],attachments:Attachment[],read:<T>(key:string,fallback:T)=>T):ResultLine[]{
 const tasks=allTasks.filter(t=>t.item_ids.includes(client)),ids=new Set(tasks.map(t=>t.id)),names=new Map(tasks.map(t=>[t.id,t.name]))
 return [...entries.filter(e=>ids.has(e.task_id)&&e.effective_date>=from&&e.effective_date<=to&&e.note?.trim()).map(e=>({text:e.note!,source:e.id,date:e.effective_date,taskId:e.task_id})),...attachments.filter(f=>ids.has(f.task_id??"")&&read<string[]>('files.'+f.task_id,[]).includes(f.id)&&f.created_at.slice(0,10)>=from&&f.created_at.slice(0,10)<=to).map(f=>({text:f.name,source:f.id,date:f.created_at.slice(0,10),taskId:f.task_id!}))].sort((a,b)=>b.date.localeCompare(a.date)).filter(s=>names.has(s.taskId))
}
export function MonthlyResults({list,lines,change}:{list:ResultLine[];lines:ResultLine[];change:(r:ResultLine[])=>void}){
 const [id,setId]=useState(''),[text,setText]=useState('');const selected=list.find(l=>l.source===id)
 return <Panel id={71} title={'Результаты периода · '+lines.length}>{lines.map(l=><div key={l.source}><b>{l.text}</b><p><a href={'/tasks/'+l.taskId}>Основание · {l.date}</a> <button onClick={()=>change(lines.filter(r=>r!==l))}>Убрать</button></p></div>)}<select aria-label="Основание результата" value={id} onChange={e=>{setId(e.target.value);setText(list.find(l=>l.source===e.target.value)?.text??'')}}><option value="">Выберите запись или итоговое вложение</option>{list.filter(l=>!lines.some(r=>r.source===l.source)).map(l=><option key={l.source} value={l.source}>{l.date} · {l.text}</option>)}</select>{selected&&<><textarea aria-label="Формулировка результата" value={text} onChange={e=>setText(e.target.value)}/><button disabled={!text.trim()} onClick={()=>{change([...lines,{...selected,text:text.trim()}]);setId('');setText('')}}>Включить в отчёт</button></>}{!list.length&&<p>За период нет записей с комментарием или отобранных файлов.</p>}</Panel>
}
