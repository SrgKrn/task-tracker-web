import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {useTaskAccess} from '../lib/nativeTasks'
import { useLocation } from 'react-router-dom'
import { formatDueDate } from '../lib/period'
import { matchesSubtask, UNASSIGNED } from '../lib/subtaskView'
import { formatClock, formatHoursRu, useTicker } from '../lib/time'
import { useToast } from '../lib/Toast'
import type { Task } from '../lib/types'
import { Check, ChevronDown, ChevronRight, Close, Plus, Search } from './Icon'
import { StopGlyph } from './Ring'
import { SubtaskRow } from './SubtaskList'
import { useSubtaskActions } from './useSubtaskActions'
import { useDragSort } from './useDragSort'
import { useMoveTask } from './useMoveTask'
import { useSprintBlocks } from './useSprintBlocks'
import { useCreateGroupedSubtask } from './useCreateGroupedSubtask'
import { EditBlockButton, NewBlockButton, SubtaskBlockEditor, TaskBlockSelect } from './SubtaskBlockEditor'

type Filter = 'all' | 'dated' | 'done'
interface DeskView {
  query: string
  filter: Filter
  grouped: boolean
  expanded: Record<string, boolean>
}
const defaultView: DeskView = { query: '', filter: 'all', grouped: true, expanded: {} }
// Возврат через «Назад» восстанавливает конкретную запись истории, даже если спринт открыт дважды.
let lastVisit: { entry: string; view: DeskView; anchor: string } | undefined

function Clock({ startedAt }: { startedAt: string }) {
  useTicker(true)
  return <time>{formatClock(startedAt)}</time>
}

export function SprintDesk({ parent, subtasks, fact, scope }: { parent: Task; subtasks: Task[]; fact: number; scope: string }) {
  const {grant,addChild,manageBlocks}=useTaskAccess(parent.id)
  const { activeTimer, isDone, rowProps } = useSubtaskActions()
  const entry = parent.id + ':' + useLocation().key
  const previous = lastVisit?.entry === entry ? lastVisit : undefined
  const [view, setView] = useState<DeskView>(() => previous?.view ?? defaultView)
  const [anchor, setAnchor] = useState(() => previous?.anchor ?? '')
  const [draft, setDraft] = useState<string | null>(null)
  const [newTaskBlock, setNewTaskBlock] = useState('')
  const [editor, setEditor] = useState<string | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const plainRows = useRef<HTMLDivElement>(null)
  const store = useSprintBlocks(parent, subtasks)
  const { add: createSubtask, busy } = useCreateGroupedSubtask(parent, store)
  const move = useMoveTask()
  const { showSuccess } = useToast()
  const { query, grouped, filter } = view
  const keys = useMemo(() => new Map(subtasks.map((task, i) => [task.id, i])), [subtasks])
  const blocks = store.groups
  const live = activeTimer && subtasks.find(task => task.id === activeTimer.task_id)
  const dated = (task: Task) => !!task.end_date && !isDone(task)
  const doneCount = subtasks.filter(isDone).length
  const visible = subtasks.filter(task => matchesSubtask(task, query)
    && (filter === 'dated' ? dated(task) : filter === 'done' ? isDone(task) : true))
  const visibleIds = new Set(visible.map(task => task.id))
  const isPlain = !grouped || !!query.trim() || !store.definitions.length
  const sortable = !grant && isPlain && !grouped && !query.trim() && filter === 'all' && visible.length > 1
  useDragSort(plainRows, { enabled: sortable, onDrop: (from, to) => move(subtasks, from, to) })

  function edit(changes: Partial<DeskView>) {
    setView(current => ({ ...current, ...changes }))
  }
  useLayoutEffect(() => {
    if (!anchor || !area.current) return
    const row = area.current.querySelector<HTMLElement>('[data-child="' + CSS.escape(anchor) + '"]')
    if (!row) return
    const frame = requestAnimationFrame(() => {
      row.querySelector<HTMLAnchorElement>('.sub-name')?.focus({ preventScroll: true })
      row.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      setAnchor('')
    })
    return () => cancelAnimationFrame(frame)
  }, [anchor, subtasks, view, blocks])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      if ((event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
      event.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  function reveal(id: string) {
    const block = blocks.find(b => b.tasks.some(task => task.id === id))
    edit({ query: '', filter: 'all', expanded: block ? { ...view.expanded, [block.key]: true } : view.expanded })
    setAnchor(id)
  }
  function add(event: React.FormEvent) {
    event.preventDefault()
    void createSubtask(draft ?? '', newTaskBlock, (task, assigned) => {
      setDraft(null)
      edit({ grouped: !!assigned, filter: 'all', query: '', expanded: { ...view.expanded, [assigned]: true } })
      setAnchor(task.id)
      if (!newTaskBlock || assigned) showSuccess('Подзадача добавлена')
    })
  }
  function startDraft(blockKey?: string) {
    setNewTaskBlock(blockKey ?? (manageBlocks && store.custom && store.definitions.length === 1 ? store.definitions[0].key : ''))
    setDraft('')
  }
  function row(task: Task) {
    const index = keys.get(task.id)!
    const repeated = !!query.trim() && subtasks.some(other => other.id !== task.id && other.name === task.name)
    const hint = repeated ? (index ? 'После «' + subtasks[index - 1].name + '»' : 'Первая в плане') : undefined
    return <SubtaskRow key={task.id} {...rowProps(task)} layout="desk" number={index + 1} hint={hint} fromDesk={parent.id} scope={scope}
      onOpen={() => { lastVisit = { entry, view, anchor: task.id } }}/>
  }
  const filters: [Filter, string, number][] = [
    ['all', 'Все', subtasks.length], ['dated', 'Со сроком', subtasks.filter(dated).length], ['done', 'Готовые', doneCount],
  ]

  return (
    <section className="sub-desk" aria-label={'Состав спринта «' + parent.name + '»'}>
      <div className="sub-desk-facts">
        <span><strong>{doneCount} из {subtasks.length}</strong> закрыто</span>
        <span>{formatHoursRu(fact)} / {formatHoursRu(parent.planned_hours)} ч</span>
        {parent.end_date && <span className="sub-desk-date">{formatDueDate(parent.end_date)}</span>}
      </div>
      {subtasks.length > 0 && <div className="sub-desk-progress" role="progressbar" aria-label="Закрыто подзадач" aria-valuenow={doneCount} aria-valuemax={subtasks.length} aria-valuemin={0}>
        <span style={{ width: (100 * doneCount / (subtasks.length || 1)) + '%' }}/>
      </div>}
      <div className="sub-desk-tools">
        <div className="sub-desk-search">
          <label><Search size={16}/><input ref={search} value={query} aria-label="Поиск по подзадачам" placeholder="Найти подзадачу"
            onChange={event => edit({ query: event.target.value })} onKeyDown={event => {
              if (event.key === 'Escape' && query) { event.stopPropagation(); event.preventDefault(); edit({ query: '' }) }
            }}/></label>
          {query && <button type="button" className="hit-44" aria-label="Очистить поиск по подзадачам"
            onClick={() => { edit({ query: '' }); search.current?.focus() }}><Close size={15}/></button>}
          {manageBlocks && <NewBlockButton onClick={() => setEditor('new')}/>}
          {addChild && <button type="button" className="sub-desk-add" aria-label="Добавить подзадачу" aria-expanded={draft !== null}
            onClick={() => draft === null ? startDraft() : setDraft(null)}><Plus size={16}/><span>Подзадача</span></button>}
        </div>
        <div className="sub-desk-filter">
          {filters.map(([id, label, count]) => <button key={id} type="button" aria-pressed={filter === id}
            onClick={() => edit({ filter: id })}>{label} <small>{count}</small></button>)}
          <select aria-label="Вид подзадач" value={grouped ? 'groups' : 'list'} onChange={e => edit({ grouped: e.target.value === 'groups' })}>
            <option value="groups">По блокам</option><option value="list">Списком</option>
          </select>
        </div>
        {live && activeTimer && <div className="sub-live">
          <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => reveal(live.id)}>Учитывается · {live.name}</button>
          <Clock startedAt={activeTimer.started_at}/>
          <button type="button" className="hit-44" aria-label="Остановить текущий таймер" onClick={rowProps(live).onStop}><StopGlyph/></button>
        </div>}
      </div>
      {draft !== null && <form onSubmit={add} className="sub-add-form mb-2">
        <div className="flex items-center gap-2">
        <input autoFocus aria-label="Название подзадачи" placeholder="Название подзадачи" value={draft} onChange={event => setDraft(event.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) } }} className="h-11 min-w-0 flex-1 bg-transparent"/>
        <button type="submit" className="h-11 text-sm text-accent-text" disabled={!draft.trim() || busy}>Добавить</button>
        <button type="button" className="hit-44" aria-label="Отменить ввод" onClick={() => setDraft(null)}><Close size={15}/></button>
        </div>{manageBlocks && <TaskBlockSelect store={store} value={newTaskBlock} onChange={setNewTaskBlock}/>}
      </form>}
      <div className="sub-columns" aria-hidden="true"><span>Подзадача</span><span>Срок</span><span>Факт / план</span><Check size={12}/></div>
      <div ref={area}>
        {!visible.length && (isPlain || filter !== 'all') ? <div className="rounded-md border border-dashed border-border p-4 text-center text-sm text-text-secondary" role="status">
          {query ? 'Ничего не найдено' : filter === 'done' ? 'Закрытых подзадач пока нет' : filter === 'dated' ? 'Открытых подзадач со сроком нет' : 'Список пуст'}
          {(query || filter !== 'all') && <button type="button" className="mx-auto block min-h-11 text-text"
            onClick={() => edit({ query: '', filter: 'all' })}>Сбросить фильтры</button>}
        </div> : isPlain ? <div className="sub-block">
          <div className="px-3 py-2 text-xs text-text-secondary">{query.trim() ? 'Совпадений · ' : 'Подзадачи · '}{visible.length}</div>
          <div ref={plainRows} className={sortable ? 'sortable' : undefined}>{visible.map(row)}</div>
        </div> : blocks.map((block, index) => {
          const rows = block.tasks.filter(task => visibleIds.has(task.id))
          if (!rows.length && (filter !== 'all' || block.tasks.length)) return null
          const open = view.expanded[block.key] ?? (index === 0 || filter !== 'all')
          return <div key={block.key} className="sub-block">
            <div className="sub-block-heading"><button type="button" className="sub-block-head" aria-expanded={open} onClick={() => edit({ expanded: { ...view.expanded, [block.key]: !open } })}>
              {open ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}
              {block.title}<small>{rows.filter(isDone).length} / {rows.length}</small>
            </button>
              {manageBlocks && block.key !== UNASSIGNED && <EditBlockButton title={block.title} onClick={() => setEditor(block.key)}/>}
            </div>
            {open && rows.map(row)}
            {manageBlocks && open && !rows.length && <button type="button" className="sub-empty-add" onClick={() => startDraft(block.key)}>
              <Plus size={14}/>Добавить первую подзадачу
            </button>}
          </div>
        })}
      </div>
      <SubtaskBlockEditor target={editor} store={store} tasks={subtasks} onClose={() => setEditor(null)}
        onSaved={key => edit({ grouped: true, query: '', filter: 'all', expanded: { ...view.expanded, [key]: true } })}/>
    </section>
  )
}
