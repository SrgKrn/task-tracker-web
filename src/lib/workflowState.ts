import {useQuery,useQueryClient} from '@tanstack/react-query'
import {useActiveWorkspaceId} from './workspace'
import {sharedCommand,useNativeTasks} from './nativeTasks'
import {supabase} from './supabaseClient'
import {useToast,describeError} from './Toast'

interface Feature {key:string;value:unknown;revision:number}
const inFlight=new Map<string,Promise<void>>()
const empty:Feature[]=[]
export function useWorkflowState(workspaceId?:string){
 const active=useActiveWorkspaceId(),ws=workspaceId??active,qc=useQueryClient(),{showError}=useToast(),key=['workflow',ws]
 const {catalog,byId}=useNativeTasks()
 const shared=!!workspaceId && catalog.tasks.some(t=>t.workspace_id===workspaceId)
 const query=useQuery({queryKey:key,enabled:!!ws&&!shared,queryFn:async()=>{
   const all:Feature[]=[]
   for(let start=0;;start+=500){
     const {data,error}=await supabase.from('workspace_features').select('key,value,revision').eq('workspace_id',ws).order('key').range(start,start+499)
     if(error)throw error
     all.push(...data)
     if(data.length<500)return all
   }
 }})
 const rows=shared?catalog.workflow.filter(r=>r.workspace_id===ws):query.data??empty
 function read<T>(name:string,fallback:T):T{return (rows.find(r=>r.key===name)?.value as T|undefined)??fallback}
 function revisionOf(name:string){return rows.find(r=>r.key===name)?.revision??0}
 async function save(name:string,value:unknown,baseRevision?:number){
   if(!ws||(!shared&&!query.isSuccess)){showError('Настройки ещё не загружены. Повторите после загрузки.');return false}
   const lock=ws+':'+name
   const prev=inFlight.get(lock)
   const revision=revisionOf(name)
   const job=(async()=>{
     if(prev)await prev
     const expected=baseRevision??(prev?(qc.getQueryData<Feature[]>(key)?.find(r=>r.key===name)?.revision??revision):revision)
     if(shared){
       const task=name.slice(name.indexOf('.')+1)
       if(byId.get(task)?.workspace_id!==ws)throw new Error('Эта настройка недоступна')
       const saved=await sharedCommand<{revision:number}>({action:'native-workflow',task,key:name,value,revision:expected})
       qc.setQueryData<Feature[]>(key,old=>[...(old??[]).filter(r=>r.key!==name),{key:name,value,revision:saved.revision}])
       await qc.invalidateQueries({queryKey:['team-overview']})
       return
     }
     const {data,error}=await supabase.rpc('save_workspace_feature',{p_workspace:ws,p_key:name,p_value:value,p_revision:expected})
     if(error)throw error
     qc.setQueryData<Feature[]>(key,old=>[...(old??[]).filter(r=>r.key!==name),{key:name,value,revision:Number(data)}])
   })()
   inFlight.set(lock,job)
   try{await job;return true}catch(e){showError(describeError(e));await qc.invalidateQueries({queryKey:shared?['team-overview']:key});return false}
   finally{if(inFlight.get(lock)===job)inFlight.delete(lock)}
 }
 return {read,save,revisionOf,ready:shared||query.isSuccess,isError:!shared&&query.isError,refetch:shared?()=>qc.invalidateQueries({queryKey:['team-overview']}):query.refetch}
}
export function useStored<T>(key:string,fallback:T,workspaceId?:string):[T,(v:T)=>Promise<boolean>]{const state=useWorkflowState(workspaceId);return [state.read(key,fallback),v=>state.save(key,v)]}
