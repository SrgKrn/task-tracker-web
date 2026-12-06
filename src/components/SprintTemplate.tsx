import {useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {useNavigate} from 'react-router-dom'
import {supabase} from '../lib/supabaseClient'
import {useStored} from '../lib/workflowState'
import {useTasks} from '../lib/queries/tasks'
import {useGroups,useGroupItems} from '../lib/queries/groups'
import {describeError,useToast} from '../lib/Toast'
import {markFresh} from '../lib/fresh'
import type {Task} from '../lib/types'
import {Panel} from './ReviewTools'
type Outline={name:string;description:string;planned_hours:number}
type Template=Outline&{source:string;item_ids:string[];children:Outline[]}
const outline=(t:Record<string,any>):Outline=>({name:t.name,description:t.description||'',planned_hours:Number(t.planned_hours||0)})
export function SprintTemplate({task}:{task:Task}){
 const {data:tasks=[]}=useTasks(),{data:groups=[]}=useGroups(),{data:allItems=[]}=useGroupItems(),{showError}=useToast(),[busy,setBusy]=useState(false),q=useQueryClient(),navigate=useNavigate()
 const [saved,setSaved]=useStored<Template[]>('templates',[])
 const [source,setSource]=useState(''),[name,setName]=useState(''),[values,setValues]=useState<Record<string,string>>({}),[carry,setCarry]=useState(false)
 const [templateName,setTemplateName]=useState(task.name)
 const current:Template={...outline(task),source:task.id,item_ids:task.item_ids,children:tasks.filter(t=>t.parent_id===task.id).map(outline)}
 const template=saved.find(t=>t.source===source)||current
 const items=allItems.filter(i=>!i.archived)
 const selected=(group:string)=>values[group]??(carry?template.item_ids.find(id=>items.some(i=>i.id===id&&i.group_id===group)):'')??''
 const ids=groups.map(g=>selected(g.id)).filter(Boolean)
 async function create(){if(busy)return;if(!name.trim()||groups.some(g=>g.required&&!selected(g.id)))return
 setBusy(true);try{const {data:id,error}=await supabase.rpc('instantiate_sprint',{p_workspace:task.workspace_id,p_name:name.trim(),p_source:template.source,p_items:ids,p_outline:outline(template),p_children:template.children});if(error)throw error;markFresh(id);await q.invalidateQueries({queryKey:['tasks']});navigate('/tasks/'+id)}catch(e){showError(describeError(e))}finally{setBusy(false)}}
 return <Panel id={19} title="Создать из шаблона"><label>Название шаблона<input value={templateName} onChange={e=>setTemplateName(e.target.value)}/></label><button disabled={!templateName.trim()} onClick={()=>{const next=[...saved.filter(s=>s.source!==task.id),{...current,name:templateName.trim()}];setSaved(next);setSource(task.id)}}>Сохранить структуру «{templateName.trim()}»</button>{saved.length>0&&<select aria-label="Шаблон" value={source} onChange={e=>{setSource(e.target.value);setValues({})}}><option value="">Текущий спринт</option>{saved.map(t=><option key={t.source} value={t.source}>{t.name}</option>)}</select>}<p>План · {template.planned_hours} ч · Подзадач · {template.children.length}</p><input placeholder="Название нового спринта" value={name} onChange={e=>setName(e.target.value)}/><label><input type="checkbox" checked={carry} onChange={e=>setCarry(e.target.checked)}/>Перенести значения групп</label>{groups.map(g=><label key={g.id}>{g.item_name}{g.required?' *':''}<select aria-label={g.item_name} value={selected(g.id)} onChange={e=>setValues({...values,[g.id]:e.target.value})}><option value="">Выберите</option>{items.filter(i=>i.group_id===g.id).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>)}<button disabled={busy||!name.trim()||groups.some(g=>g.required&&!selected(g.id))} onClick={create}>Создать спринт</button></Panel>
}
