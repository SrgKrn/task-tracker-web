import {useQuery,useQueryClient} from '@tanstack/react-query'
import {useActiveWorkspaceId} from './workspace'
import {supabase} from './supabaseClient'
import {useToast,describeError} from './Toast'

interface Feature {key:string;value:unknown;revision:number}
const inFlight=new Map<string,Promise<void>>()
const empty:Feature[]=[]
export function useWorkflowState(workspaceId?:string){
 const active=useActiveWorkspaceId(),ws=workspaceId??active,qc=useQueryClient(),{showError}=useToast(),key=['workflow',ws]
 const query=useQuery({queryKey:key,enabled:!!ws,queryFn:async()=>{
   const all:Feature[]=[]
   for(let start=0;;start+=500){
     const {data,error}=await supabase.from('workspace_features').select('key,value,revision').eq('workspace_id',ws).order('key').range(start,start+499)
     if(error)throw error
     all.push(...data)
     if(data.length<500)return all
   }
 }})
 const rows=query.data??empty
 function read<T>(name:string,fallback:T):T{return (rows.find(r=>r.key===name)?.value as T|undefined)??fallback}
 function revisionOf(name:string){return rows.find(r=>r.key===name)?.revision??0}
 async function save(name:string,value:unknown,baseRevision?:number){
   if(!ws||!query.isSuccess){showError('Настройки ещё не загружены. Повторите после загрузки.');return false}
   const lock=ws+':'+name
   const prev=inFlight.get(lock)
   const revision=revisionOf(name)
   const job=(async()=>{
     if(prev)await prev
     const expected=baseRevision??(prev?(qc.getQueryData<Feature[]>(key)?.find(r=>r.key===name)?.revision??revision):revision)
     const {data,error}=await supabase.rpc('save_workspace_feature',{p_workspace:ws,p_key:name,p_value:value,p_revision:expected})
     if(error)throw error
     qc.setQueryData<Feature[]>(key,old=>[...(old??[]).filter(r=>r.key!==name),{key:name,value,revision:Number(data)}])
   })()
   inFlight.set(lock,job)
   try{await job;return true}catch(e){showError(describeError(e));await qc.invalidateQueries({queryKey:key});return false}
   finally{if(inFlight.get(lock)===job)inFlight.delete(lock)}
 }
 return {read,save,revisionOf,ready:query.isSuccess,isError:query.isError,refetch:query.refetch}
}
export function useStored<T>(key:string,fallback:T):[T,(v:T)=>Promise<boolean>]{const state=useWorkflowState();return [state.read(key,fallback),v=>state.save(key,v)]}
