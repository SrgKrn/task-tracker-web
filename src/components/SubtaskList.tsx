import { useId, useRef, useState } from 'react'
import { useTaskAccess } from '../lib/nativeTasks'
import { addInputId, setOpen, startAdding, stopAdding, useAddingFor } from '../lib/expanded'
import { Link, useNavigate } from 'react-router-dom'
import { Menu, usePopoverMode } from './Popover'
import { PlayGlyph, Ring, StopGlyph, type RingState } from './Ring'
import { Check, Plus } from './Icon'
import { tap } from '../lib/haptics'
import { useSprintBlocks, type SprintBlocks } from './useSprintBlocks'
import { useCreateGroupedSubtask } from './useCreateGroupedSubtask'
import { EditBlockButton, NewBlockButton, SubtaskBlockEditor, TaskBlockSelect } from './SubtaskBlockEditor'
import { useSubtaskActions } from './useSubtaskActions'
import { useMoveTask } from './useMoveTask'
import { useDragSort } from './useDragSort'
import { elapsedHours, formatClock, formatHoursRu, useTicker } from '../lib/time'
import { isOverdue } from '../lib/tree'
import { formatDueDate } from '../lib/period'
import { COMPACT_SPRINT_LIMIT, matchesSubtask, previewSubtasks, UNASSIGNED } from '../lib/subtaskView'
import type { ActiveTimer, Status, Task } from '../lib/types'
import './subtasks.css'

interface SubtaskListProps {
  parent: Task
  subtasks: Task[]
  /** «скрыть готовые» из списка задач действует и внутри раскрытого спринта */
  hideDone?: boolean
  /** в списке задач состав висит под строкой спринта с отступом; в карточке — во всю ширину */
  nested?: boolean
  id?: string
  childQuery?: string
  scope?: string
}


export function SubtaskList({ parent, subtasks, hideDone = false, nested = false, id, childQuery = '', scope }: SubtaskListProps) {
  const {grant,manageBlocks,addChild}=useTaskAccess(parent.id)
  const { activeTimer, isDone, rowProps } = useSubtaskActions()
  const store = useSprintBlocks(parent, subtasks)
  const [editor, setEditor] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const boxRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLDivElement>(null)
  const moveTask = useMoveTask()
  const long = subtasks.length > COMPACT_SPRINT_LIMIT
  const preview = long && !expanded
  const visible = hideDone && !(long && expanded) ? subtasks.filter(task => !isDone(task)) : subtasks
  const rows = preview ? previewSubtasks(visible, activeTimer?.task_id, isDone, childQuery) : visible
  const grouped = !preview && store.definitions.length > 0
  const canSort = !grant && !preview && !grouped && rows.length > 1
  useDragSort(boxRef, { enabled: canSort, onDrop: (from, to) => moveTask(rows, from, to) })

  const matches = childQuery ? visible.filter(task => matchesSubtask(task, childQuery)).length : 0
  const title = expanded ? 'Подзадачи · ' + subtasks.length : childQuery ? 'Совпадения · ' + matches :
    rows.some(task => task.end_date) ? 'Ближайшие подзадачи' : 'Подзадачи'
  function toggle() {
    if (expanded) titleRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    setExpanded(!expanded)
    titleRef.current?.focus({ preventScroll: true })
  }
  function row(task: Task, hint?: string) {
    return <SubtaskRow key={task.id} {...rowProps(task)} layout={nested ? 'inline' : 'card'} scope={scope} hint={hint}/>
  }
  const visibleIds = new Set(rows.map(task => task.id))
  const blockTitles = new Map<string, string>()
  if (preview && store.custom) for (const block of store.definitions) for (const taskId of block.taskIds) blockTitles.set(taskId, block.title)

  return (
    <section id={id} className={nested ? 'sub-preview' : 'sub-preview sub-card-list'} aria-label={'Подзадачи спринта «' + parent.name + '»'}>
      {long && <div ref={titleRef} tabIndex={-1} className="sub-preview-title">{title}</div>}
      <div ref={boxRef} id={listId} className={canSort ? 'sortable' : undefined} data-revealed={long && expanded || undefined}>
        {grouped ? store.groups.map(block => {
          const children = block.tasks.filter(task => visibleIds.has(task.id))
          if (!children.length && block.tasks.length) return null
          return <div key={block.key} className="sub-inline-group">
            <div className="sub-inline-head"><strong>{block.title}</strong><small>{children.length}</small>
              {manageBlocks && block.key !== UNASSIGNED && <EditBlockButton title={block.title} onClick={() => setEditor(block.key)}/>}
            </div>
            {children.map(task => row(task))}
          </div>
        }) : rows.map(task => row(task, blockTitles.get(task.id)))}
      </div>
      {preview && !rows.length && <p className="text-sm text-text-secondary">{childQuery ? 'Нет видимых совпадений' : 'Все подзадачи закрыты'}</p>}
      {!preview && visible.length < subtasks.length && <p className="text-sm text-text-secondary">Скрыто готовых: {subtasks.length - visible.length}</p>}
      <div className="sub-preview-footer">
        {long && <button type="button" className="sub-show-all" aria-controls={listId} aria-expanded={expanded} onClick={toggle}>
          {expanded ? 'Свернуть' : 'Показать все'}
        </button>}
        {manageBlocks && <NewBlockButton onClick={() => setEditor('new')}/>}
        {addChild && <AddSubtask manageBlocks={manageBlocks} parent={parent} store={store} formKey={nested ? parent.id : 'card-' + parent.id} onCreated={() => setExpanded(true)}/>}
      </div>
      <SubtaskBlockEditor target={editor} store={store} tasks={subtasks} onClose={() => setEditor(null)} onSaved={() => setExpanded(true)}/>
    </section>
  )
}

export function SubtaskRow({
  task,
  status,
  activeTimer,
  canClose, canTrack=true,
  onStart,
  onStop,
  onToggleDone,
  layout = 'card',
  number,
  hint,
  onOpen,
  fromDesk,
  scope = '',
}: {
  task: Task
  status: Status | undefined
  activeTimer: ActiveTimer | null | undefined
  canTrack?:boolean
  canClose: boolean
  onStart: () => void
  onStop: () => void
  onToggleDone: () => void
  layout?: 'card' | 'inline' | 'desk'
  number?: number
  hint?: string
  onOpen?: () => void
  fromDesk?: string
  scope?: string
}) {
  const isRunning = activeTimer?.task_id === task.id
  useTicker(isRunning)
  // правый клик на компьютере — меню у курсора (0.61)
  const popoverMode = usePopoverMode()
  const navigate = useNavigate()
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)

  const done = !!status?.is_final
  const fact = isRunning && activeTimer ? task.fact_hours + elapsedHours(activeTimer.started_at) : task.fact_hours
  const hasPlan = task.planned_hours > 0
  const pct = hasPlan ? (fact / task.planned_hours) * 100 : 0
  const overdue = isOverdue(task, status)
  const ringState: RingState = done ? 'done' : pct > 100 ? 'over' : isRunning ? 'running' : 'idle'
  const bg = isRunning ? 'var(--timer-bg)' : 'var(--surface)'
  // отклик кольца — только на смену, не при каждом открытии списка
  const [prevRunning, setPrevRunning] = useState(isRunning)
  const [ringChanged, setRingChanged] = useState(false)
  if (prevRunning !== isRunning) {
    setPrevRunning(isRunning)
    setRingChanged(true)
  }

  const hours = hasPlan
    ? `${formatHoursRu(fact)} / ${formatHoursRu(task.planned_hours)} ч`
    : `${formatHoursRu(fact)} ч`
  const due = task.end_date ? formatDueDate(task.end_date) : ''

  return (
    <div
      data-sort-row
      data-child={task.id}
      className="sub-row"
      data-layout={layout}
      data-running={isRunning || undefined}
      style={isRunning ? { background: bg, boxShadow: 'inset 2px 0 0 var(--accent)' } : undefined}
      onContextMenu={(e) => {
        if (!popoverMode) return
        e.preventDefault()
        setMenuAt({ x: e.clientX, y: e.clientY })
      }}
    >
      {menuAt && (
        <Menu
          anchor={menuAt}
          label="Действия с подзадачей"
          onClose={() => setMenuAt(null)}
          items={[
            { label: 'Открыть', onSelect: () => { onOpen?.(); navigate(`/tasks/${task.id}${scope}`, { state: fromDesk ? { subtaskDesk: fromDesk } : null }) } },
            ...(isRunning || canTrack ? [isRunning ? { label: 'Остановить учёт', onSelect: onStop } : { label: 'Начать учёт', onSelect: onStart }] : []),
            ...(canClose ? [{ label: done ? 'Вернуть в работу' : 'Готово', onSelect: onToggleDone }] : []),
          ]}
        />
      )}
      {/* как в строке задачи (0.60): под учётом центр кольца залит терракотой */}
      <span data-no-drag key={isRunning ? 'run' : 'idle'} className={`sub-ring relative shrink-0 rounded-full ${ringChanged ? (isRunning ? 'ring-pop ring-to-run' : 'ring-pop ring-to-idle') : ''}`}>
      <Ring
        size={23}
        pct={done ? 100 : pct}
        state={ringState}
        centerBg={isRunning ? 'var(--accent)' : bg}
        onClick={canTrack || isRunning ? () => {
          tap()
          if (isRunning) onStop()
          else onStart()
        } : undefined}
        ariaLabel={`${isRunning ? 'Остановить учёт' : 'Начать учёт'}: ${task.name}`}
      >
        {isRunning ? (
          <StopGlyph size={7} color="var(--on-accent)" />
        ) : done ? (
          <Check size={11} className="text-success" />
        ) : (
          canTrack ? <PlayGlyph size={6} /> : null
        )}
      </Ring>
      </span>

      <Link to={`/tasks/${task.id}${scope}`} state={fromDesk ? { subtaskDesk: fromDesk } : undefined} onClick={onOpen} className="sub-name">
        {number !== undefined && <small className="sub-number">{String(number).padStart(2, '0')}</small>}
        <span className="min-w-0">
        <span
          title={task.name}
          className={`sub-label block ${done ? 'text-text-secondary line-through' : 'text-text'}`}
          style={layout === 'desk' ? undefined : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {task.name}
        </span>
        {hint && <small className="sub-hint">{hint}</small>}
        </span>
      </Link>

      <span className={'sub-due' + (overdue ? ' text-danger-text' : '')} title={overdue ? 'Просрочено · ' + due : due || undefined}>
        {isRunning && activeTimer ? <time>{formatClock(activeTimer.started_at)}</time> : due || (layout === 'inline' ? hours : '—')}
      </span>
      {layout !== 'inline' && <span className="sub-hours">{hours}</span>}
      {canClose && (
        <button
          type="button"
          data-no-drag
          title={done ? 'Вернуть в работу' : 'Закрыть подзадачу'}
          onClick={() => {
            tap()
            onToggleDone()
          }}
          aria-pressed={done}
          aria-label={done ? `Вернуть в работу: ${task.name}` : `Закрыть: ${task.name}`}
          className="sub-done"
        >
          <span>{done && <Check size={11}/>}</span>
        </button>
      )}
    </div>
  )
}

/** Название — и всё: значения групп подзадача берёт у спринта. */
function AddSubtask({ parent, store, formKey, onCreated, manageBlocks }: { manageBlocks:boolean; parent: Task; store: SprintBlocks; formKey: string; onCreated: () => void }) {
  const { add, busy } = useCreateGroupedSubtask(parent, store)
  const editing = useAddingFor() === formKey
  const [name, setName] = useState('')
  const [blockKey, setBlockKey] = useState('')

  function submit() {
    void add(name, blockKey, () => {
      setName('')
      setOpen(parent.id, true)
      onCreated()
    })
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => { setBlockKey(manageBlocks && store.custom && store.definitions.length === 1 ? store.definitions[0].key : ''); startAdding(formKey) }}
        className="sub-add-task"
      >
        <Plus size={14} />
        Подзадача
      </button>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="sub-add-form"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !name.trim() && !busy) stopAdding(formKey)
      }}
    >
      <div className="flex items-center gap-1.5">
      <input
        id={addInputId(formKey)}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          // Enter обрабатываем сами, как во всех полях приложения: неявная отправка формы
          // срабатывала не везде, и следующее название дописывалось к предыдущему
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
          if (e.key === 'Escape') {
            setName('')
            stopAdding(formKey)
          }
        }}
        placeholder="Название подзадачи"
        aria-label={`Новая подзадача в «${parent.name}»`}
        className="min-w-0 flex-1 bg-transparent text-[length:var(--input-size)] text-text placeholder:text-text-tertiary"
        // фокус уже показывает рамка всей строки — второе кольцо вокруг поля лишнее
        style={{ outline: 'none', boxShadow: 'none' }}
      />
      <button
        type="submit"
        disabled={!name.trim() || busy}
        className="h-9 shrink-0 rounded-sm bg-accent px-3 text-sm font-medium text-on-accent disabled:opacity-50"
      >
        Добавить
      </button>
      </div>
      {manageBlocks && <TaskBlockSelect store={store} value={blockKey} onChange={setBlockKey}/> }
    </form>
  )
}
