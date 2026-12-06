import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAccountSharing } from '../lib/accountSharing'
import { shareChoices, type Scope } from '../lib/teamSharing'
import type { TeamData } from '../lib/team'
import { InviteControl, MemberRows } from './AccountShareControls'
import { ChevronRight, Users } from './Icon'
import { fieldClass, ListGroup, SectionTitle, Sheet } from './ui'

type ItemLocation = Scope & { by: 'node' | 'item' }

function locationLabel(location: ItemLocation) {
  if (location.by === 'item') return 'Все проекты · ' + location.name
  return location.path === location.name ? location.name : [location.path, location.name].join(' › ')
}

function ItemParticipants({ data, location }: { data: TeamData; location: ItemLocation }) {
  const [open, setOpen] = useState(false)
  const isNode = location.by === 'node'
  const members = isNode
    ? data.members.filter(member => member.node_id === location.id)
    : data.itemMembers.filter(member => member.item_id === location.id)
  const colleagues = members.filter(member => member.id !== data.me.id)
  const myAccess = members.find(member => member.id === data.me.id)?.access ?? 0
  const preview = colleagues.length
    ? colleagues.slice(0, 3).map(member => member.label).join(', ') + (colleagues.length > 3 ? ' и ещё ' + (colleagues.length - 3) : '')
    : 'Пока только вы'

  return <>
    <ListGroup>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-hover">
        <Users size={18} className="shrink-0 text-accent-text"/>
        <span className="min-w-0 flex-1">
          <strong className="block text-base font-medium text-text">Участники <span className="tabular text-sm text-text-secondary">{members.length}</span></strong>
          <span className="block truncate text-xs text-text-secondary">{preview}</span>
        </span>
        <ChevronRight size={16} className="text-text-tertiary"/>
      </button>
    </ListGroup>
    <Sheet open={open} onClose={() => setOpen(false)} title="Участники и доступ">
      {open && <div className="grid gap-3">
        <p className="break-words text-sm text-text-secondary">{locationLabel(location)}</p>
        <MemberRows members={members} data={data} target={{
          field: isNode ? 'node_id' : 'item_id', id: location.id, access: myAccess,
        }}/>
      </div>}
    </Sheet>
  </>
}

export function ItemSharing({ itemId }: { itemId: string }) {
  const { data, isError, refetch } = useAccountSharing()
  const [chosen, setChosen] = useState('')
  const options = useMemo(() => {
    if (!data) return []
    const placements = new Set(data.nodes.filter(node => node.source_item === itemId).map(node => node.id))
    return shareChoices(data).filter((scope): scope is ItemLocation =>
      (scope.by === 'item' && scope.id === itemId) || (scope.by === 'node' && placements.has(scope.id)))
  }, [data, itemId])

  if (!data) return <p className="text-sm text-text-secondary" role="status">{isError
    ? <>Не удалось загрузить участников. <button type="button" className="text-accent-text" onClick={() => void refetch()}>Повторить</button></>
    : 'Загружаем участников…'}</p>
  if (!options.length) return null

  const placements = options.filter(option => option.by === 'node')
  // Одно значение группы может встречаться в разных проектах. Для них требуется явный выбор.
  const location = chosen ? options.find(option => option.by + option.id === chosen)
    : placements.length > 1 ? undefined : placements[0] ?? options[0]
  const by = location?.by === 'node' ? 'Node' : 'Item'

  return <section className="grid gap-2" aria-label="Совместная работа с карточкой">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <SectionTitle>Совместная работа</SectionTitle>
      {location && <InviteControl key={location.by + location.id} by={by} id={location.id}/>}
    </div>
    {options.length > 1 && <label className="grid min-w-0 gap-1 text-sm font-medium text-text-secondary">
      Где открыть доступ
      <select className={fieldClass + ' w-full min-w-0'} value={location ? location.by + location.id : ''}
        onChange={event => setChosen(event.target.value)}>
        {!location && <option value="" disabled>Выберите проект</option>}
        {options.map(option => <option key={option.by + option.id} value={option.by + option.id}>{locationLabel(option)}</option>)}
      </select>
    </label>}
    {location && <>
      <ItemParticipants key={location.by + location.id} data={data} location={location}/>
      <Link to={'/tasks?' + (location.by === 'node' ? 'section=' : 'item=') + location.id}
        className="inline-flex min-h-9 items-center gap-1 justify-self-start text-sm font-medium text-accent-text">
        Задачи раздела <ChevronRight size={14}/>
      </Link>
    </>}
  </section>
}
