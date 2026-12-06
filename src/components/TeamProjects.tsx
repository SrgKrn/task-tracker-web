import {useMemo,useState} from 'react'
import {Link,useNavigate,useSearchParams} from 'react-router-dom'
import {useSharingAction} from '../lib/accountSharing'
import {ancestry,kinds,roles,type TeamData,type TeamNode,type SharedItem} from '../lib/team'
import {taskCount} from '../lib/teamSharing'
import {useActiveWorkspaceId,useWorkspaces} from '../lib/workspace'
import {Book,Briefcase,ChevronRight,Mosaic,Plus,Search} from './Icon'
import {Button,EmptyState,fieldClass,ListGroup,Sheet} from './ui'

const kindIcons={project:Briefcase,section:Book,element:Mosaic}
const newTitles={project:'Новый проект',section:'Новый раздел',element:'Новый элемент'}

export function NewProjectNode({workspace,parent}:{workspace:{id:string;name:string};parent?:TeamNode}){
  const [open,setOpen]=useState(false),[name,setName]=useState('')
  const {execute,busy}=useSharingAction(),navigate=useNavigate()
  if(parent&&(parent.access!==5||parent.kind==='element'))return null
  const kind=parent?(parent.kind==='project'?'section':'element'):'project'
  const title=newTitles[kind]
  return <>
    <Button onClick={()=>{setName('');setOpen(true)}} aria-label={title}><Plus size={15}/>{kind==='element'?'Элемент':kinds[kind]}</Button>
    <Sheet open={open} onClose={()=>setOpen(false)} title={title}>
      <form className="grid gap-3" onSubmit={async event=>{
        event.preventDefault()
        const result=await execute({action:'node',workspace:workspace.id,parent:parent?.id,name},(kind==='element'?'Элемент':kinds[kind])+' создан.')
        if(result?.id){setOpen(false);navigate('/tasks?section='+result.id)}
      }}>
        <p className="text-sm text-text-secondary">{parent?workspace.name+' › '+parent.name:workspace.name}</p>
        <label className="grid gap-1 text-sm font-medium text-text-secondary">Название
          <input autoFocus required maxLength={150} className={fieldClass} value={name} onChange={event=>setName(event.target.value)}/>
        </label>
        <Button type="submit" variant="primary" disabled={busy||!name.trim()}>Создать</Button>
      </form>
    </Sheet>
  </>
}

export function ItemPlacements({data,item}:{data:TeamData;item:SharedItem}){
  const [open,setOpen]=useState(false),[parent,setParent]=useState('')
  const {execute,busy}=useSharingAction(),navigate=useNavigate()
  const attached=data.nodes.filter(n=>n.source_item===item.id&&n.access>0)
  const sections=data.nodes.filter(n=>n.workspace_id===item.workspace_id&&n.kind==='section'&&n.access===5&&!attached.some(a=>a.parent_id===n.id))
  if(!attached.length&&!(item.access===5&&sections.length))return null
  return <section className="grid gap-2"><h2 className="text-md font-semibold text-text">В проектах</h2>
    {attached.map(n=><Link className="inline-flex min-h-9 items-center gap-1 text-sm text-accent-text" key={n.id} to={'/tasks?section='+n.id}>{ancestry(data.nodes,n.id).map(a=>a.name).join(' › ')}<ChevronRight size={14}/></Link>)}
    {item.access===5&&!!sections.length&&<Button className="justify-self-start" onClick={()=>{setParent('');setOpen(true)}}>Разместить в разделе</Button>}
    <Sheet open={open} onClose={()=>setOpen(false)} title="Разместить в разделе">
      <form className="grid gap-3" onSubmit={async event=>{
        event.preventDefault()
        const result=await execute({action:'node',parent,source:item.id,name:item.name},'Элемент добавлен в раздел.')
        if(result?.id){setOpen(false);navigate('/tasks?section='+result.id)}
      }}><label className="grid gap-1 text-sm text-text-secondary">Раздел для «{item.name}»
        <select className={fieldClass} value={parent} required onChange={e=>setParent(e.target.value)}><option value="">Выберите раздел</option>
          {sections.map(s=><option key={s.id} value={s.id}>{ancestry(data.nodes,s.id).map(n=>n.name).join(' › ')}</option>)}</select></label>
        <Button type="submit" variant="primary" disabled={busy||!parent}>Добавить элемент</Button>
      </form>
    </Sheet>
  </section>
}

export function TeamProjects({data}:{data:TeamData}){
  const [params,setParams]=useSearchParams(),[search,setSearch]=useState('')
  const {data:owned=[]}=useWorkspaces(),active=useActiveWorkspaceId()
  const workspaces=new Map(owned.map(w=>[w.id,w.name]))
  const visible=data.nodes.filter(n=>n.access>0)
  for(const n of visible)workspaces.set(n.workspace_id,n.workspace)
  const requested=params.get('workspace')
  const current=requested&&workspaces.has(requested)?requested:
    visible.some(n=>n.workspace_id===active)?active:visible[0]?.workspace_id??active
  const ownWorkspace=owned.find(w=>w.id===current)
  const query=search.trim().toLocaleLowerCase('ru')
  const nodes=visible.filter(n=>n.workspace_id===current)
  const visibleIds=new Set(nodes.map(n=>n.id))
  const rows=query?nodes.filter(n=>n.name.toLocaleLowerCase('ru').includes(query)):nodes.filter(n=>!n.parent_id||!visibleIds.has(n.parent_id))
  const counts=useMemo(()=>{
    const result=new Map<string,number>(),all=new Map(data.nodes.map(n=>[n.id,n]))
    for(const task of data.tasks){
      let n=all.get(task.node_id)
      while(n){result.set(n.id,(result.get(n.id)??0)+1);n=n.parent_id?all.get(n.parent_id):undefined}
    }
    return result
  },[data.nodes,data.tasks])
  return <section className="grid gap-3" aria-label="Проекты и разделы">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-text-secondary">Пространство
        <select className={fieldClass} value={current} onChange={e=>{setSearch('');setParams({view:'projects',workspace:e.target.value})}}>
          {[...workspaces].map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
      {ownWorkspace&&<NewProjectNode key={ownWorkspace.id} workspace={ownWorkspace}/>}
    </div>
    {!!nodes.length&&<label className="flex min-h-11 items-center gap-2 rounded-sm bg-surface-sunken px-3 text-text-secondary"><Search size={16}/>
      <input type="search" aria-label="Поиск проектов и разделов" placeholder="Найти проект, раздел или элемент" value={search} onChange={e=>setSearch(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[length:var(--input-size)] text-text outline-none"/></label>}
    {rows.length?<ListGroup>{rows.map(n=>{
      const Icon=kindIcons[n.kind]
      const path=ancestry(data.nodes,n.id).slice(0,-1).map(a=>a.name).join(' › ')
      return <Link key={n.id} to={'/tasks?section='+n.id} className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-surface-hover">
        <Icon size={18} className="shrink-0 text-accent-text"/><span className="min-w-0 flex-1"><strong className="block break-words text-base font-medium text-text">{n.name}</strong>
          <small className="block text-xs text-text-secondary">{path?path+' · ':''}{kinds[n.kind]} · {taskCount(counts.get(n.id)??0)}{n.access<5?' · '+roles[n.access]:''}</small></span><ChevronRight size={15} className="text-text-tertiary"/>
      </Link>
    })}</ListGroup>:<EmptyState title={query?'Ничего не нашлось':'Здесь пока нет проектов'}>{query?'Попробуйте другое название.':ownWorkspace?'Создайте проект, чтобы добавить разделы и пригласить коллег.':'Здесь появятся проекты и разделы, которыми с вами поделились.'}</EmptyState>}
  </section>
}
