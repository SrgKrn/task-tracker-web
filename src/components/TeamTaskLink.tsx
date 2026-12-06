import {useAccountSharing} from '../lib/accountSharing'
import {SharingBlock} from './AccountShareControls'

export function TeamTaskLink({id}:{id:string}){
  const {data}=useAccountSharing()
  const task=data?.tasks.find(t=>t.id===id)
  return data&&task?<SharingBlock data={data} task={task}/>:null
}
