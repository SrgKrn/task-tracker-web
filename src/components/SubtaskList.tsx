import { useId, useRef, useState } from 'react'
import { addInputId, setOpen, startAdding, stopAdding, useAddingFor } from '../lib/expanded'
import { Link, useNavigate } from 'react-router-dom'
import { Menu, usePopoverMode } from './Popover'
import { PlayGlyph, Ring, StopGlyph, type RingState } from './Ring'
import { Check, Plus } from './Icon'
import { tap } from '../lib/haptics'
import { describeError, useToast } from '../lib/Toast'
import { useCreateTask } from '../lib/queries/tasks'
import { useSubtaskActions } from './useSubtaskActions'
import { useMoveTask } from './useMoveTask'
import { useDragSort } from './useDragSort'
import { elapsedHours, formatClock, formatHoursRu, useTicker } from '../lib/time'
import { isOverdue } from '../lib/tree'
import { formatDueDate } from '../lib/period'
import { COMPACT_SPRINT_LIMIT, matchesSubtask, previewSubtasks } from '../lib/subtaskView'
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
}


export function SubtaskList({ parent, subtasks, hideDone = false, nested = false, id, childQuery = '' }: SubtaskListProps) {
  const { activeTimer, isDone, rowProps } = useSubtaskActions()
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const boxRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLDivElement>(null)
  const moveTask = useMoveTask()
  const compact = nested && subtasks.length > COMPACT_SPRINT_LIMIT
  const visible = (hideDone && !(compact && expanded)) ? subtasks.filter(task => !isDone(task)) : subtasks
  const rows = compact && !expanded ? previewSubtasks(visible, activeTimer?.task_id, isDone, childQuery) : visible
  const canSort = rows.length > 1 && (!compact || expanded)
  useDragSort(boxRef, { enabled: canSort, onDrop: (from, to) => moveTask(rows, from, to) })

  if (compact) {
    const matches = childQuery ? visible.filter(task => matchesSubtask(task, childQuery)).length : 0
    const title = expanded ? 'Подзадачи · ' + subtasks.length :
      childQuery ? 'Совпадения · ' + matches : rows.some(task => task.end_date) ? 'Ближайшие подзадачи' : 'Подзадачи'
    function toggle() {
      if (expanded) titleRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      setExpanded(!expanded)
      // Кнопка внизу переедет за новую последнюю строку. Оставляем фокус у начала состава.
      titleRef.current?.focus({ preventScroll: true })
    }
    return (
      <section id={id} className="sub-preview" aria-label={'Подзадачи спринта «' + parent.name + '»'}>
        <div ref={titleRef} tabIndex={-1} className="sub-preview-title">{title}</div>
        <div ref={boxRef} id={listId} className={canSort ? 'sortable' : undefined} data-revealed={expanded || undefined}>
          {rows.map(task => <SubtaskRow key={task.id} {...rowProps(task)} layout="inline" />)}
        </div>
        {!rows.length && <p className="text-sm text-text-secondary">{childQuery ? 'Нет видимых совпадений' : 'Все подзадачи закрыты'}</p>}
        <div className="sub-preview-footer">
          <button type="button" className="sub-show-all" aria-controls={listId} aria-expanded={expanded} onClick={toggle}>
            {expanded ? 'Свернуть' : 'Показать все'}
          </button>
          <AddSubtask parent={parent} onCreated={() => setExpanded(true)} />
        </div>
      </section>
    )
  }
  return (
    <div
      id={id}
      ref={boxRef}
      className={`flex flex-col gap-1.5 ${canSort ? 'sortable' : ''} ${nested ? 'ml-4 border-l border-divider pt-0.5 pb-3 pl-3' : ''}`}
    >
      {visible.map(task => <SubtaskRow key={task.id} {...rowProps(task)} />)}

      {visible.length < subtasks.length && (
        <span className="px-1 text-sm text-text-secondary">Скрыто готовых: {subtasks.length - visible.length}</span>
      )}

      <AddSubtask parent={parent} />
    </div>
  )
}

export function SubtaskRow({
  task,
  status,
  activeTimer,
  canClose,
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
  const dense = layout !== 'card'
  const bg = isRunning ? 'var(--timer-bg)' : dense ? 'var(--surface)' : 'var(--surface-sunken)'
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
      className={dense ? 'sub-row' : 'flex min-h-12 items-center gap-2.5 rounded-sm py-2 pr-2.5 pl-2'}
      data-layout={layout}
      data-running={isRunning || undefined}
      style={{ background: dense && !isRunning ? undefined : bg, boxShadow: isRunning ? 'inset 2px 0 0 var(--accent)' : undefined }}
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
            isRunning ? { label: 'Остановить учёт', onSelect: onStop } : { label: 'Начать учёт', onSelect: onStart },
            ...(canClose ? [{ label: done ? 'Вернуть в работу' : 'Готово', onSelect: onToggleDone }] : []),
          ]}
        />
      )}
      {/* как в строке задачи (0.60): под учётом центр кольца залит терракотой */}
      <span data-no-drag key={isRunning ? 'run' : 'idle'} className={`sub-ring relative shrink-0 rounded-full ${ringChanged ? (isRunning ? 'ring-pop ring-to-run' : 'ring-pop ring-to-idle') : ''}`}>
      <Ring
        size={dense ? 23 : 26}
        pct={done ? 100 : pct}
        state={ringState}
        centerBg={isRunning ? 'var(--accent)' : bg}
        onClick={() => {
          tap()
          if (isRunning) onStop()
          else onStart()
        }}
        ariaLabel={`${isRunning ? 'Остановить учёт' : 'Начать учёт'}: ${task.name}`}
      >
        {isRunning ? (
          <StopGlyph size={7} color="var(--on-accent)" />
        ) : done ? (
          <Check size={11} className="text-success" />
        ) : (
          <PlayGlyph size={6} />
        )}
      </Ring>
      </span>

      <Link to={`/tasks/${task.id}${scope}`} state={fromDesk ? { subtaskDesk: fromDesk } : undefined} onClick={onOpen} className={dense ? 'sub-name' : 'min-w-0 flex-1'}>
        {number !== undefined && <small className="sub-number">{String(number).padStart(2, '0')}</small>}
        <span className="min-w-0">
        <span
          title={task.name}
          className={`block ${dense ? 'sub-label' : 'text-base leading-[1.3]'} ${done ? 'text-text-secondary line-through' : 'text-text'}`}
          style={layout === 'desk' ? undefined : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
        >
          {task.name}
        </span>
        {hint && <small className="sub-hint">{hint}</small>}
        </span>
        {!dense && <span className="flex min-w-0 items-center gap-1.5 text-sm leading-[1.4] whitespace-nowrap text-text-secondary">
          <span className="tabular shrink-0 text-xs">{hours}</span>
          {due && (
            <span className={`truncate ${overdue ? 'font-medium text-danger-text' : ''}`}>
              · {overdue ? `просрочено, ${due.toLowerCase()}` : `до ${due.toLowerCase()}`}
            </span>
          )}
        </span>}
      </Link>

      {dense && <span className={'sub-due' + (overdue ? ' text-danger-text' : '')} title={due || undefined}>
        {isRunning && activeTimer ? <time>{formatClock(activeTimer.started_at)}</time> : due || (layout === 'desk' ? '—' : '')}
      </span>}
      {layout === 'desk' && <span className="sub-hours">{hours}</span>}
      {!dense && isRunning && activeTimer ? (
        <span className="tabular shrink-0 font-mono text-sm font-medium text-accent-text">
          {formatClock(activeTimer.started_at)}
        </span>
      ) : canClose ? (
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
          className={dense ? 'sub-done' : `hit-44 flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium ${
            done ? 'bg-success-soft text-success-text' : 'border border-border bg-surface text-text-secondary'
          }`}
        >
          {dense ? <span>{done && <Check size={11}/>}</span> : <>{done && <Check size={11} />}{done ? 'Готово' : 'Закрыть'}</>}
        </button>
      ) : null}
    </div>
  )
}

/** Название — и всё: значения групп подзадача берёт у спринта. */
function AddSubtask({ parent, onCreated }: { parent: Task; onCreated?: () => void }) {
  const createTask = useCreateTask()
  const { showError } = useToast()
  const editing = useAddingFor() === parent.id
  const [name, setName] = useState('')

  function submit() {
    const value = name.trim()
    if (!value || createTask.isPending) return
    createTask.mutate(
      {
        name: value,
        parent_id: parent.id,
        status_id: null,
        planned_hours: 0,
        start_date: null,
        end_date: null,
      },
      {
        onError: (error) => showError(describeError(error)),
        // поле остаётся открытым: состав спринта обычно набирают сразу несколькими строками.
        // Спринт с первой подзадачей запоминаем раскрытым — в нём теперь есть что показывать
        onSuccess: () => {
          setName('')
          setOpen(parent.id, true)
          onCreated?.()
        },
      },
    )
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => startAdding(parent.id)}
        className="flex min-h-11 items-center gap-2 rounded-sm border border-dashed border-border-strong px-3 text-left text-sm text-text-secondary"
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
      className="flex items-center gap-1.5 rounded-sm border border-accent bg-surface py-1 pr-1 pl-3"
    >
      <input
        id={addInputId(parent.id)}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={(e) => {
          if (!e.currentTarget.value.trim()) stopAdding(parent.id)
        }}
        onKeyDown={(e) => {
          // Enter обрабатываем сами, как во всех полях приложения: неявная отправка формы
          // срабатывала не везде, и следующее название дописывалось к предыдущему
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
          if (e.key === 'Escape') {
            setName('')
            stopAdding(parent.id)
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
        disabled={!name.trim() || createTask.isPending}
        className="h-9 shrink-0 rounded-sm bg-accent px-3 text-sm font-medium text-on-accent disabled:opacity-50"
      >
        Добавить
      </button>
    </form>
  )
}
