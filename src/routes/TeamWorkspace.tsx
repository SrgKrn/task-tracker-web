import {Navigate,useNavigate,useSearchParams} from 'react-router-dom'
import {TeamHub} from '../components/TeamHub'
import {useAuth} from '../lib/AuthContext'
import {accountDestination,useAccountSharing,useSharingAction} from '../lib/accountSharing'
import './team.css'

export function TeamWorkspace(){
  const {session,loading}=useAuth()
  const query=useAccountSharing(), {execute,busy}=useSharingAction()
  const [params]=useSearchParams(),navigate=useNavigate()
  if(loading)return null
  if(!session)return <Navigate to="/login" replace/>
  const destination=accountDestination(params)
  if(destination)return <Navigate to={destination} replace/>
  if(params.has('item'))return <Navigate to={'/tasks?item='+encodeURIComponent(params.get('item')??'')} replace/>
  if(!query.data)return <p className="p-5 text-sm text-text-secondary" role="status">{query.isError?query.error.message:'Открываем совместную работу…'}</p>
  return <TeamHub data={query.data} params={params} execute={execute} busy={busy}
    open={p=>navigate(accountDestination(new URLSearchParams(p))??'/team')}/>
}
