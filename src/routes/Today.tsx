import { Overdue } from '../components/ReviewTools'
import { ProfileButton } from '../components/Avatar'
import { useTip } from '../lib/tips'
import { WorkspaceTag } from '../components/Workspaces'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDeferredDelete } from '../components/useDeferredDelete'
import { useRevealOnLoad } from '../lib/reveal'
import { DayPlanSheet } from '../components/DayPlanSheet'
import { DayByMethod } from '../components/DayByMethod'
import { MethodInfoSheet, PriorityBadge } from '../components/Priority'
import { TodayTile } from '../components/DayTile'
import { MeetingsBlock } from '../components/MeetingsBlock'
import { NewTaskSheet } from '../components/NewTaskSheet'
import { Ring } from '../components/Ring'
import { ArrowRight, Check, ChevronDown, ChevronUp, EyeOff, Grip, History, Settings2 } from '../components/Icon'
import { TaskListItem, isOverdue } from '../components/TaskListItem'
import { useToggleDone } from '../components/useToggleDone'
import { Button, ClientDot, EmptyState, ListGroup, Overline, SectionTitle, Sheet, Switch, TaskRowSkeleton } from '../components/ui'
import { describeError, useToast } from '../lib/Toast'
import { tap } from '../lib/haptics'
import { PlayGlyph } from '../components/Ring'
import {
  addDays,
  currentWeekRange,
  formatDueDate,
  formatShortDate,
  formatTodayLabel,
  nextFriday,
  todayStr,
} from '../lib/period'
import { useTimeEntriesInRange } from '../lib/queries/dashboard'
import { useGroupModel } from '../lib/groups'
import { useStatuses } from '../lib/queries/statuses'
import { useDuplicateTask, useSetPlanDate, useTasks, useUpdateTask } from '../lib/queries/tasks'
import { useActiveTimer, useStartTimer, useStopTimer } from '../lib/queries/timer'
import { usePriorityMethod, useTipsIntroDone, useUserSettings } from '../lib/queries/userSettings'
import { useDayTiles, useMinuteClock } from '../lib/dayTile'
import { useActiveWorkspace } from '../lib/workspace'
import { useMediaQuery } from '../lib/device'
import { dayNormFor, normSettingsOf } from '../lib/norm'
import { TASKS, elapsedHours, entryMinutes, formatHoursMinutes, formatHoursRu, plural, useTicker } from '../lib/time'
import { isInDay, planSections } from '../lib/dayPlan'
import { usePref } from '../lib/prefs'
import { useTaskSort } from '../lib/taskSort'
import { childrenByParent, rollupFact } from '../lib/tree'
import type { Task } from '../lib/types'
import { usePopoverMode } from '../components/Popover'
import {
  DEFAULT_WIDGETS,
  WIDGET_LABEL,
  moveWidget,
  normalizeWidgets,
  stepWidget,
  widgetSize,
  type TodayWidget,
  type WidgetPrefs,
  type WidgetSize,
} from '../lib/todayWidgets'

const METHOD_SHORT = { eisenhower: 'Эйзенхауэр', frog: 'Лягушка', '135': '1-3-5', abcde: 'ABCDE' } as const
const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
/** готовые названия первой задачи: касание открывает окно, где название уже вписано */
const FIRST_TASKS = ['Разобрать почту', 'Спланировать неделю', 'Позвонить']

export function Today() {
  const today = todayStr()
  const week = useMemo(() => currentWeekRange(), [])

  const { data: tasks = [], isLoading } = useTasks()
  const { data: statuses = [] } = useStatuses()
  const model = useGroupModel()
  const { data: activeTimer } = useActiveTimer()
  const workspace = useActiveWorkspace()
  const method = usePriorityMethod()
  const [methodInfo, setMethodInfo] = useState(false)
  const { data: weekEntries = [] } = useTimeEntriesInRange(week.from, week.to)

  const startTimer = useStartTimer()
  const stopTimer = useStopTimer()
  const updateTask = useUpdateTask()
  const setPlanDate = useSetPlanDate()
  const duplicateTask = useDuplicateTask()
  // удаление из списка — с «Вернуть» вместо окна подтверждения (0.60)
  const deferredDelete = useDeferredDelete()
  // данные пришли после заготовок — строки проявляются лесенкой
  const pageRef = useRef<HTMLDivElement>(null)
  useRevealOnLoad(pageRef, isLoading)
  const toggleDone = useToggleDone()
  const { showError, showSuccess } = useToast()
  const onError = (error: unknown) => showError(describeError(error))
  useTicker(!!activeTimer)

  const [postponing, setPostponing] = useState<Task | null>(null)
  const [planning, setPlanning] = useState(false)
  // «Недавние» — две недели учёта: задачи, к которым возвращаются, но не на сегодня
  const recentFrom = useMemo(() => addDays(today, -13), [today])
  const { data: recentEntries = [] } = useTimeEntriesInRange(recentFrom, today)

  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])
  const manualSort = useTaskSort() === 'manual'
  const childrenOf = useMemo(() => childrenByParent(tasks, manualSort), [tasks, manualSort])

  /** факт по дням недели — из одного запроса за всю неделю */
  const factByDay = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of weekEntries) {
      const day = e.effective_date
      map.set(day, (map.get(day) ?? 0) + entryMinutes(e) / 60)
    }
    return map
  }, [weekEntries])

  const trackedTodayTaskIds = useMemo(
    () => new Set(weekEntries.filter((e) => e.effective_date === today).map((e) => e.task_id)),
    [weekEntries, today],
  )

  // учёт по задаче другого пространства в кольцо этого дня не идёт: у пространств своя норма
  const liveHours = activeTimer && taskById.has(activeTimer.task_id) ? elapsedHours(activeTimer.started_at) : 0
  const dayFact = (factByDay.get(today) ?? 0) + liveHours
  /*
   * Без нормы кольцо раньше молча считало от 8 ч («0 из 8 ч» у «Личных дел», где нормы нет).
   * Теперь честно: кольцо копит время и делает круг за каждый час, подпись — «без нормы».
   */
  const normOfDay = dayNormFor(today, normSettingsOf(workspace))
  const hasNorm = normOfDay != null && normOfDay > 0
  const dayNorm = hasNorm ? normOfDay : 0
  const ringPct = hasNorm ? (dayFact / dayNorm) * 100 : dayFact > 0 ? ((dayFact % 1) || 1) * 100 : 0
  const [firstTask, setFirstTask] = useState<string | null>(null)
  const [widgetsOpen, setWidgetsOpen] = useState(false)
  const [storedWidgets, setWidgets] = usePref<WidgetPrefs>('semternity.todayWidgets', DEFAULT_WIDGETS)
  // новые виджеты из будущих версий дописываются в конец, неизвестные отбрасываются
  const widgets = normalizeWidgets(storedWidgets)
  // компьютер (0.65): сетка виджетов, настройка прямо на экране — порядок, ширина, скрыть
  const desktop = usePopoverMode()
  const [editing, setEditing] = useState(false)
  const [dragW, setDragW] = useState<TodayWidget | null>(null)
  const [overW, setOverW] = useState<TodayWidget | null>(null)

  // плитка дня: идущий учёт дорисовывается раз в минуту, а не каждую секунду
  const { data: settings, isLoading: settingsLoading } = useUserSettings()
  const showTile = !settingsLoading && settings?.show_time_block !== false
  const narrow = useMediaQuery('(max-width: 359px)')
  // телефон: рядом с плиткой кольцо поменьше, чтобы подписи дня шли одной строкой (0.67)
  const phone = useMediaQuery('(max-width: 479px)')
  const minute = useMinuteClock(!!activeTimer)
  const { tiles: todayTiles } = useDayTiles(today, today, today, minute)
  const todayTile = todayTiles.get(today)

  /*
   * Подсказки 0.43 — когда человек дошёл до функции: первая задача, первый учёт, кольцо
   * после первого записанного времени (если нормы нет), плитка с первого часа; методика и
   * хронология — с 3-го и 5-го дня пользования.
   */
  useTip('new-task', !isLoading && tasks.length === 0)
  useTip('timer', !isLoading && tasks.length > 0 && !activeTimer)
  useTip('ring-done', !isLoading && tasks.length > 0)
  useTip('ring', !hasNorm && !activeTimer && (factByDay.get(today) ?? 0) > 0)
  // 0.65.3: всё — в первый день; методика и хронология — после знакомства, плитка — после любого учёта
  const introDone = useTipsIntroDone()
  useTip('tile', showTile && !!todayTile && dayFact > 0)
  useTip('method', introDone && method === 'none' && tasks.length > 0)
  useTip('history', introDone)

  /*
   * День — это то, что выбрано на сегодня (plan_date), ежедневные задачи и всё, по чему идёт
   * или шёл учёт: начатая «не из плана» задача подтягивается сама. Раньше сюда падало всё,
   * чей срок захватывает сегодня, — спринты и длинные задачи висели в списке неделями, и он
   * не отвечал на вопрос «чем я занимаюсь сегодня». Срок теперь только подсказывает выбор.
   */
  const todayTasks = useMemo(
    () => tasks.filter((t: Task) => isInDay(t, today, activeTimer?.task_id, trackedTodayTaskIds)),
    [tasks, activeTimer, trackedTodayTaskIds, today],
  )

  const isDone = useCallback((t: Task) => !!(t.status_id && statusById.get(t.status_id)?.is_final), [statusById])
  /*
   * Счётчик под «Сегодня» раньше считал все строки, включая уже закрытые, — «5 задач на
   * день» при трёх, которые осталось сделать. Теперь открытые идут первыми и считаются
   * отдельно от готовых: число совпадает с тем, что видно.
   */
  const openToday = todayTasks.filter((t) => !isDone(t))
  const doneToday = todayTasks.length - openToday.length
  const todayRows = [...openToday, ...todayTasks.filter(isDone)]
  const todayCountLabel =
    openToday.length > 0
      ? doneToday
        ? `${plural(openToday.length, TASKS)} · ${doneToday} готово`
        : `${plural(openToday.length, TASKS)} на день`
      : doneToday > 0
        ? `всё готово · ${doneToday}`
        : 'задач на день нет'

  /*
   * Подзадача, чей спринт тоже в списке дня, встаёт под него; остальные — на верхний
   * уровень со строкой «↳ спринт» над названием.
   */
  const inToday = new Set(todayRows.map((t) => t.id))
  const topRows = todayRows.filter((t) => !(t.parent_id && inToday.has(t.parent_id)))
  const nestedOf = (id: string) => todayRows.filter((t) => t.parent_id === id)

  /** flat — раскладка по методике: подзадачи не под спринтом, у каждой подписан спринт */
  function renderRow(task: Task, subtasksBelow: boolean, flat = false) {
    return (
      <TaskListItem
        task={task}
        // в матрице квадрант уже назван заголовком раздела, лягушка — своей карточкой:
        // значок в строке их повторял бы
        badge={flat && (method === 'eisenhower' || method === 'frog') ? undefined : <PriorityBadge task={task} method={method} today={today} />}
        status={task.status_id ? statusById.get(task.status_id) : undefined}
        showStage
        label={model.listLabel(task)}
        color={model.colorOf(task)}
        activeTimer={activeTimer}
        onStartTimer={() => startTimer.mutate(task.id, { onError })}
        onStopTimer={() => stopTimer.mutate(undefined, { onError })}
        onDuplicate={() => duplicateTask.mutate({ task }, { onError, onSuccess: () => showSuccess('Копия создана') })}
        onDelete={() => deferredDelete(task)}
        onToggleDone={() => toggleDone(task)}
        // снять можно только то, что выбрано: учёт и ежедневные задачи держат её в дне сами
        onUnplan={
          task.plan_date === today && !lockedIds.has(task.id)
            ? () => setPlanDate.mutate({ ids: [task.id], date: null }, { onError })
            : undefined
        }
        subtasks={childrenOf.get(task.id)}
        expandable={false}
        subtasksBelow={subtasksBelow}
        // под своим спринтом строка «↳ спринт» лишняя — вложенность видна и так
        parentName={task.parent_id && (flat || !inToday.has(task.parent_id)) ? taskById.get(task.parent_id)?.name : undefined}
      />
    )
  }

  /** задачи с учётом за две недели, свежие первыми — для «Недавних» и подсказок выбора */
  const recentTaskIds = useMemo(() => {
    const ids: string[] = []
    const sorted = [...recentEntries]
      .filter((e) => e.entry_type === 'timer')
      .sort((a, b) => (b.started_at ?? b.created_at).localeCompare(a.started_at ?? a.created_at))
    for (const e of sorted) if (!ids.includes(e.task_id)) ids.push(e.task_id)
    return ids
  }, [recentEntries])

  /** Недавние: последние задачи с учётом, открытые и не из списка на сегодня. */
  const recentTasks = useMemo(() => {
    const shown = new Set(todayTasks.map((t) => t.id))
    const ids: string[] = []
    for (const taskId of recentTaskIds) {
      const t = taskById.get(taskId)
      if (!t || shown.has(t.id) || isDone(t)) continue
      const parent = t.parent_id ? taskById.get(t.parent_id) : undefined
      if (parent && isDone(parent)) continue
      ids.push(t.id)
      if (ids.length >= 4) break
    }
    return ids.map((id) => taskById.get(id)!)
  }, [recentTaskIds, todayTasks, taskById, isDone])

  /* выбор на день: что предложить и что уже выбрано */
  // расчёт дешёвый, а ручная мемоизация с Set'ами мешала компилятору React оптимизировать экран
  const lockedIds = new Set(trackedTodayTaskIds)
  if (activeTimer) lockedIds.add(activeTimer.task_id)
  for (const t of tasks) if (t.is_daily || t.frog_date === today) lockedIds.add(t.id)
  const sections = planSections({ tasks, childrenOf, isDone, today, recentTaskIds, lockedIds })
  const plannedIds = new Set(sections.find((s) => s.key === 'planned')?.tasks.map((t) => t.id) ?? [])
  const suggestedCount = sections
    .filter((s) => s.key === 'carry' || s.key === 'due')
    .reduce((n, s) => n + s.tasks.length, 0)
  const planMeta = useCallback(
    (t: Task) => {
      const parent = t.parent_id ? taskById.get(t.parent_id) : undefined
      return [parent?.name, model.listLabel(parent ?? t)].filter(Boolean).join(' · ')
    },
    [taskById, model],
  )

  /** срок переносится с отменой: «Вернуть» ставит прежний */
  function postpone(task: Task, date: string, label: string) {
    setPostponing(null)
    const previous = task.end_date
    updateTask.mutate(
      { id: task.id, fields: { end_date: date } },
      {
        onError,
        onSuccess: () =>
          showSuccess(`Срок — ${label}`, {
            label: 'Вернуть',
            onAction: () => updateTask.mutate({ id: task.id, fields: { end_date: previous } }, { onError }),
          }),
      },
    )
  }

  const overdueTasks = useMemo(
    () => tasks.filter((t) => isOverdue(t, t.status_id ? statusById.get(t.status_id) : undefined)),
    [tasks, statusById],
  )

  const maxDayValue = Math.max(dayNorm, 1, ...week.days.map((d) => factByDay.get(d) ?? 0))
  const normPct = (dayNorm / maxDayValue) * 100
  const weekTotal = week.days.reduce((sum, d) => sum + (factByDay.get(d) ?? 0), 0) + liveHours
  const dayOver = dayFact - dayNorm

  const tileOn = widgets.on.includes('tile') && showTile && !!todayTile && (hasNorm || dayFact > 0)

  /* ── виджеты экрана (0.57): включаются и переставляются в «Виджетах» ── */
  const dayWidget = (
    <div className="mx-5 mt-1 flex items-center gap-3 rounded-lg border border-border bg-surface px-3.5 py-4 lg:p-4">
      <span data-tip="ring" className="shrink-0 rounded-full">
        <Ring size={tileOn && phone ? 72 : 88} pct={ringPct} state="running" centerBg="var(--surface)" marker={hasNorm}>
          <span className="flex flex-col items-center gap-0.5">
            <span className="tabular text-lg font-medium text-text">{formatHoursRu(dayFact)}</span>
            <span className="text-xs text-text-secondary">{hasNorm ? `из ${formatHoursRu(dayNorm)} ч` : 'без нормы'}</span>
          </span>
        </Ring>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
        <span className="flex items-center gap-1.5 text-text">
          <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-accent" />
          {hasNorm ? (
            <span className="min-w-0 truncate">
              {dayOver >= 0.05 ? (
                <>
                  Норма · <span className="text-warning-text">+{formatHoursMinutes(dayOver)}</span>
                </>
              ) : dayFact >= dayNorm ? (
                'Норма выполнена'
              ) : (
                `Ещё ${formatHoursMinutes(dayNorm - dayFact)}`
              )}
            </span>
          ) : (
            <Link to="/settings/plan" className="min-w-0 truncate text-accent-text underline decoration-dotted underline-offset-4">
              Задать норму дня
            </Link>
          )}
        </span>
        <span className="flex items-center gap-1.5 text-text-secondary">
          <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--ring-idle)]" />
          <span className="min-w-0 truncate first-letter:uppercase">{todayCountLabel}</span>
        </span>
        {/* неделя — здесь, только если её виджет выключен: одна цифра дважды на экране сбивает (0.67) */}
        {!widgets.on.includes('week') && (
          <span className="flex items-center gap-1.5 text-text-secondary">
            <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--bar-past)]" />
            <span className="min-w-0 truncate">
              за неделю <span className="tabular text-xs">{formatHoursRu(weekTotal)} ч</span>
            </span>
          </span>
        )}
      </div>
      {/* плитка дня — квадратом справа; на узких телефонах (до 360 px) меньше */}
      {tileOn && todayTile && (
        <span data-tip="tile" className="shrink-0 rounded-sm">
          <TodayTile tile={todayTile} day={today} size={narrow ? 56 : 72} />
        </span>
      )}
    </div>
  )

  const weekWidget = (
    <div className={`px-5 pt-5 ${desktop ? 'mx-5 mt-5 rounded-md border border-border bg-surface p-4' : 'lg:sticky lg:top-6 lg:mt-5 lg:rounded-md lg:border lg:border-border lg:bg-surface lg:p-4'}`}>
      <div className="mb-3 flex items-baseline justify-between">
        <SectionTitle>Неделя</SectionTitle>
        <span className="tabular text-sm text-text">{formatHoursRu(weekTotal)} ч</span>
      </div>
      <div className="relative flex h-14 items-end gap-1.5 lg:h-24">
        {hasNorm && (
          <span
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border-strong"
            style={{ bottom: `${normPct}%` }}
            aria-hidden
          />
        )}
        {week.days.map((day) => {
          const fact = (factByDay.get(day) ?? 0) + (day === today ? liveHours : 0)
          const isFuture = day > today
          const height = fact > 0 ? Math.max(8, Math.min(100, (fact / maxDayValue) * 100)) : 3
          return (
            <span key={day} className="flex h-full flex-1 items-end justify-center">
              <span
                className="w-3/5 max-w-7 rounded-t-xs"
                title={`${formatHoursRu(fact)} ч`}
                style={{
                  height: `${height}%`,
                  background:
                    day === today ? 'var(--accent)' : fact > 0 ? 'var(--bar-past)' : isFuture ? 'var(--bar-future)' : 'var(--bar-empty)',
                }}
              />
            </span>
          )
        })}
      </div>
      <div className="flex gap-1.5 pt-1.5">
        {week.days.map((day, i) => {
          const fact = (factByDay.get(day) ?? 0) + (day === today ? liveHours : 0)
          const isToday = day === today
          return (
            <span key={day} className="flex flex-1 flex-col items-center gap-px">
              <span className={`text-xs ${isToday ? 'font-medium text-accent-text' : 'text-text-secondary'}`}>{WEEKDAYS[i]}</span>
              <span
                className={`tabular text-xs ${
                  isToday ? 'text-accent-text' : hasNorm && fact > dayNorm ? 'text-text' : 'text-text-secondary'
                }`}
              >
                {fact > 0 ? formatHoursRu(fact) : '—'}
              </span>
            </span>
          )
        })}
      </div>
    </div>
  )

  const overdueWidget = overdueTasks.length > 0 && (
    <div className="flex flex-col gap-2 px-5 pt-5">
      <SectionTitle count={overdueTasks.length} tone="danger">Просрочено</SectionTitle>
      <Overdue tasks={overdueTasks}/>
      <ListGroup className="border-[var(--danger-line)]">
        {overdueTasks.map((task) => {
          const fact = rollupFact(task, childrenOf.get(task.id))
          const pct = task.planned_hours > 0 ? Math.round((fact / task.planned_hours) * 100) : 0
          // у подзадачи важнее спринт, чем группы: «Созвон» без спринта ни о чём не говорит
          const category = task.parent_id ? (taskById.get(task.parent_id)?.name ?? '') : model.listLabel(task)
          return (
            <div key={task.id} className="flex min-h-[var(--row-task)] items-center gap-3 px-3 py-2.5">
              <Ring
                size={32}
                pct={pct}
                state="over"
                track="var(--ring-track-danger)"
                onClick={() => {
                  tap()
                  startTimer.mutate(task.id, { onError })
                }}
                ariaLabel={`Начать учёт: ${task.name}`}
              >
                <PlayGlyph />
              </Ring>
              <Link to={`/tasks/${task.id}`} className="min-w-0 flex-1">
                <p title={task.name} className="truncate text-base font-medium text-text">
                  {task.name}
                </p>
                <span className="flex min-w-0 items-center gap-1.5 text-sm whitespace-nowrap text-text-secondary">
                  <span className="shrink-0 font-medium text-danger-text">
                    срок {task.end_date ? formatDueDate(task.end_date, today).toLowerCase() : ''}
                  </span>
                  {category && (
                    <>
                      <span aria-hidden>·</span>
                      <ClientDot color={task.parent_id ? null : model.colorOf(task)} />
                      <span className="min-w-0 truncate">{category}</span>
                    </>
                  )}
                </span>
              </Link>
              <Button variant="ghost" className="-mr-1 shrink-0 text-danger-text" onClick={() => setPostponing(task)}>
                Перенести
              </Button>
            </div>
          )
        })}
      </ListGroup>
    </div>
  )

  // встречи — того календаря, что привязан к этому пространству (Профиль → Google Календарь)
  const meetingsWidget = (
    <MeetingsBlock date={today} entries={weekEntries.filter((e) => e.effective_date === today)} activeTimer={activeTimer} />
  )

  const planWidget = (
    <div className="flex flex-col gap-2 px-5 pt-5 pb-2">
      <div className="flex min-h-11 items-center justify-between">
        <div className="flex items-center gap-2">
          <div data-tip="method" className="rounded-xs">
            <SectionTitle>План дня</SectionTitle>
          </div>
          {method !== 'none' && (
            <button
              type="button"
              onClick={() => setMethodInfo(true)}
              className="hit-44 flex h-6 items-center rounded-full bg-surface-sunken px-2 text-xs font-medium text-text-secondary"
              aria-label="Как работает методика"
            >
              {METHOD_SHORT[method]} · ?
            </button>
          )}
        </div>
        {todayTasks.length > 0 && (
          <Button variant="ghost" className="-mr-2 text-accent-text" onClick={() => setPlanning(true)}>
            Изменить
          </Button>
        )}
      </div>

      {isLoading && (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <TaskRowSkeleton key={i} />
          ))}
        </div>
      )}

      {!isLoading && method !== 'none' && (todayTasks.length > 0 || method === 'frog') && (
        <DayByMethod
          method={method}
          today={today}
          tasks={todayRows}
          allTasks={tasks}
          isDone={isDone}
          started={(t) => trackedTodayTaskIds.has(t.id) || activeTimer?.task_id === t.id}
          lockedIds={lockedIds}
          candidates={sections.filter((sec) => sec.key !== 'planned').flatMap((sec) => sec.tasks)}
          metaOf={planMeta}
          renderRow={(t) => renderRow(t, false, true)}
          onPlan={() => setPlanning(true)}
        />
      )}

      {!isLoading && method === 'none' && topRows.length > 0 && (
        <ListGroup>
          {topRows.map((task) => {
            const below = nestedOf(task.id)
            return (
              <div key={task.id} className="flex flex-col">
                {renderRow(task, below.length > 0)}
                {below.length > 0 && (
                  <div className="ml-7 flex flex-col divide-y divide-divider border-l border-divider">
                    {below.map((sub) => (
                      <div key={sub.id}>{renderRow(sub, false)}</div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </ListGroup>
      )}

      {/* самый первый заход: задач нет вовсе — не «спланируйте день», а «создайте первую» */}
      {!isLoading && tasks.length === 0 && (
        <div className="flex flex-col items-start gap-2.5 rounded-md border border-dashed border-border-strong px-4 py-4">
          <span className="text-md font-semibold text-text">Что сделать первым?</span>
          <span className="text-sm text-text-secondary">Хватит одного названия. Нажмите на пример или на «+».</span>
          <span className="flex flex-wrap gap-1.5">
            {FIRST_TASKS.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setFirstTask(name)}
                className="h-9 rounded-full border border-border bg-surface px-3 text-sm text-text active:bg-surface-sunken lg:hover:bg-surface-hover"
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setFirstTask('')}
              className="h-9 rounded-full border border-border bg-surface px-3 text-sm text-text-secondary active:bg-surface-sunken lg:hover:bg-surface-hover"
            >
              Своё…
            </button>
          </span>
        </div>
      )}

      {!isLoading && tasks.length > 0 && todayTasks.length === 0 && (
        <button
          type="button"
          onClick={() => setPlanning(true)}
          className="flex min-h-[72px] items-center gap-3.5 rounded-md border border-[var(--selected-border)] bg-surface-selected px-4 py-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-md font-semibold text-text">Что делаем сегодня?</span>
            <span className="block text-sm text-text-secondary">
              {suggestedCount > 0
                ? `Отметьте задачи на день — ${suggestedCount} уже предложено`
                : 'Отметьте задачи на день — это займёт полминуты'}
            </span>
          </span>
          <ArrowRight size={18} className="text-accent-text" />
        </button>
      )}
    </div>
  )

  const recentWidget = !isLoading && recentTasks.length > 0 && (
    <div className="flex flex-col gap-2 px-5 pt-3 pb-2">
      <SectionTitle>Недавние</SectionTitle>
      <ListGroup>
        {recentTasks.map((task) => {
          const parent = task.parent_id ? taskById.get(task.parent_id) : undefined
          const client = model.listLabel(parent ?? task)
          return (
            <div key={task.id} className="flex min-h-12 items-center gap-3 px-3 py-2">
              <Ring
                size={30}
                pct={0}
                state="idle"
                onClick={() => {
                  tap()
                  startTimer.mutate(task.id, { onError })
                }}
                ariaLabel={`Начать учёт: ${task.name}`}
              >
                <PlayGlyph />
              </Ring>
              <Link to={`/tasks/${task.id}`} className="min-w-0 flex-1 py-1">
                <span className="block truncate text-base text-text">{task.name}</span>
                {(parent || client) && (
                  <span className="flex min-w-0 items-center gap-1.5 text-sm text-text-secondary">
                    {parent && <span className="min-w-0 truncate">{parent.name}</span>}
                    {parent && client && <span aria-hidden>·</span>}
                    {client && <ClientDot color={model.colorOf(parent ?? task)} />}
                    {client && <span className="min-w-0 truncate">{client}</span>}
                  </span>
                )}
              </Link>
            </div>
          )
        })}
      </ListGroup>
    </div>
  )

  const blocks: Record<TodayWidget, React.ReactNode> = {
    day: dayWidget,
    tile: null,
    week: weekWidget,
    overdue: overdueWidget,
    meetings: meetingsWidget,
    plan: planWidget,
    recent: recentWidget,
  }
  const shown = widgets.order.filter((id) => widgets.on.includes(id) && id !== 'tile')

  return (
    <div ref={pageRef} className="page page-wide mx-auto flex max-w-lg flex-col">
      <div className="safe-top">
        {/* верхняя строка: дата и пространство слева, хронология и профиль справа */}
        <div className="flex min-h-11 items-center gap-2 px-5 pt-3 lg:pt-4">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <Overline className="truncate">{formatTodayLabel()}</Overline>
            <WorkspaceTag />
          </div>
          <Link
            to="/history"
            data-tip="history"
            aria-label="Хронология: учёт, правки и изменения по дням"
            className="hit-44 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary lg:hover:bg-surface-hover"
          >
            <History size={17} />
          </Link>
          <ProfileButton />
        </div>
        {/* крупный заголовок, как в Asana; «Виджеты» — что и в каком порядке на экране */}
        <div className="flex items-end justify-between gap-3 px-5 pt-1 pb-3">
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-text">Сегодня</h1>
          <button
            type="button"
            onClick={() => (desktop ? setEditing((v) => !v) : setWidgetsOpen(true))}
            aria-pressed={desktop ? editing : undefined}
            className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${
              editing ? 'border-accent bg-accent text-on-accent' : 'border-border bg-surface text-text-secondary lg:hover:bg-surface-hover lg:hover:text-text'
            }`}
          >
            {editing ? <Check size={14} /> : <Settings2 size={14} />}
            {editing ? 'Готово' : 'Виджеты'}
          </button>
        </div>
      </div>

      <Link to="/team" className="mx-5 mb-3 flex min-h-11 items-center gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm hover:bg-surface-hover lg:hidden">
        <span><strong className="block text-text">Совместная работа</strong><span className="text-xs text-text-secondary">Пригласить в задачу или раздел</span></span>
        <span className="ml-auto text-accent-text" aria-hidden="true">→</span>
      </Link>
      {desktop ? (
        <>
          {editing && (
            <div className="mx-5 mb-1 flex flex-wrap items-center gap-1.5 rounded-md border border-dashed border-border-strong bg-surface-sunken px-3 py-2.5" role="group" aria-label="Какие виджеты показывать">
              <span className="mr-1 text-sm text-text-secondary">Показывать:</span>
              {widgets.order.map((id) => {
                const on = widgets.on.includes(id)
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    title={WIDGET_LABEL[id].hint}
                    onClick={() => setWidgets({ ...widgets, on: on ? widgets.on.filter((x) => x !== id) : [...widgets.on, id] })}
                    className={`flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors ${
                      on ? 'border-accent bg-surface-selected text-accent-text' : 'border-border bg-surface text-text-secondary hover:text-text'
                    }`}
                  >
                    {on && <Check size={12} />}
                    {WIDGET_LABEL[id].title}
                  </button>
                )
              })}
              <span className="ml-auto text-xs text-text-tertiary">Порядок — за ручку или стрелками</span>
            </div>
          )}
          {/* сетка в две колонки: половинки встают парами, пустые места добирают следующие */}
          <div className="grid grid-flow-row-dense grid-cols-2 items-start pb-6">
            {shown.map((id) => {
              const size = widgetSize(widgets, id)
              const canDrop = !!dragW && dragW !== id
              return (
                <section
                  key={id}
                  data-today-widget={id}
                  aria-label={WIDGET_LABEL[id].title}
                  data-editing={editing || undefined}
                  data-dragging={dragW === id || undefined}
                  data-drop-over={canDrop && overW === id ? '' : undefined}
                  className={`today-cell min-w-0 pb-1 ${size === 'full' ? 'col-span-2' : ''}`}
                  onDragOver={(e) => {
                    if (!canDrop) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    if (overW !== id) setOverW(id)
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverW((o) => (o === id ? null : o))
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (dragW && dragW !== id) setWidgets({ ...widgets, order: moveWidget(widgets.order, dragW, id) })
                    setDragW(null)
                    setOverW(null)
                  }}
                >
                  {editing && (
                    <div className="mx-5 mt-4 -mb-2 flex h-8 items-center gap-1 rounded-sm bg-surface-sunken pr-1">
                      <button
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-semternity-widget', id)
                          e.dataTransfer.effectAllowed = 'move'
                          const cell = e.currentTarget.closest('section')
                          if (cell) e.dataTransfer.setDragImage(cell, 24, 16)
                          setDragW(id)
                        }}
                        onDragEnd={() => {
                          setDragW(null)
                          setOverW(null)
                        }}
                        onKeyDown={(e) => {
                          const step = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0
                          if (!step) return
                          e.preventDefault()
                          setWidgets({ ...widgets, order: stepWidget(widgets.order, shown, id, step) })
                        }}
                        aria-label={`Переставить «${WIDGET_LABEL[id].title}»: тяните или стрелки`}
                        title="Тяните, чтобы переставить"
                        className="flex h-8 w-7 shrink-0 cursor-grab items-center justify-center rounded-sm text-text-tertiary hover:text-text active:cursor-grabbing"
                      >
                        <Grip size={14} />
                      </button>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">{WIDGET_LABEL[id].title}</span>
                      <span className="flex rounded-xs bg-surface p-0.5" role="group" aria-label="Ширина">
                        {(['half', 'full'] as WidgetSize[]).map((s) => (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={size === s}
                            onClick={() => setWidgets({ ...widgets, size: { ...widgets.size, [id]: s } })}
                            className={`h-6 rounded-xs px-2 text-xs font-medium ${size === s ? 'bg-surface-selected text-accent-text' : 'text-text-secondary hover:text-text'}`}
                          >
                            {s === 'half' ? '½' : 'Вся строка'}
                          </button>
                        ))}
                      </span>
                      <button
                        type="button"
                        onClick={() => setWidgets({ ...widgets, on: widgets.on.filter((x) => x !== id) })}
                        aria-label={`Скрыть «${WIDGET_LABEL[id].title}»`}
                        title="Скрыть"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-text-tertiary hover:bg-surface hover:text-text"
                      >
                        <EyeOff size={14} />
                      </button>
                    </div>
                  )}
                  {blocks[id]}
                </section>
              )
            })}
            {shown.length === 0 && (
              <div className="col-span-2 px-5 pt-4">
                <EmptyState title="Все виджеты выключены">Нажмите «Виджеты» и включите нужные — день, план, встречи.</EmptyState>
              </div>
            )}
          </div>
        </>
      ) : (
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-10">
        <div className="min-w-0">
          {shown.map((id) => (
            <div key={id} className={id === 'week' ? 'lg:hidden' : undefined}>
              {blocks[id]}
            </div>
          ))}
          {shown.length === 0 && (
            <div className="px-5 pt-4">
              <EmptyState title="Все виджеты выключены">Включите нужные в «Виджетах» — день, план, встречи.</EmptyState>
            </div>
          )}
        </div>
        {shown.includes('week') && <div className="hidden lg:block">{weekWidget}</div>}
      </div>
      )}
      <NewTaskSheet open={firstTask !== null} onClose={() => setFirstTask(null)} preset={{ title: firstTask ?? '', planDate: today }} />

      <Sheet anchored open={widgetsOpen} onClose={() => setWidgetsOpen(false)} title="Виджеты">
        <span className="-mt-2 text-sm text-text-secondary">Что показывать на «Сегодня» и в каком порядке. Запоминается на этом устройстве.</span>
        <ListGroup>
          {widgets.order.map((id, i) => {
            const on = widgets.on.includes(id)
            const move = (dir: -1 | 1) => {
              const next = [...widgets.order]
              const j = i + dir
              if (j < 0 || j >= next.length) return
              ;[next[i], next[j]] = [next[j], next[i]]
              setWidgets({ ...widgets, order: next })
            }
            return (
              <div key={id} className="flex min-h-13 items-center gap-2 px-3.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-base text-text">{WIDGET_LABEL[id].title}</span>
                  <span className="truncate text-sm text-text-secondary">{WIDGET_LABEL[id].hint}</span>
                </span>
                {id !== 'tile' && (
                  <>
                    <button type="button" onClick={() => move(-1)} disabled={i === 0} aria-label="Выше" className="hit-44 flex h-8 w-7 items-center justify-center text-text-secondary disabled:opacity-30">
                      <ChevronUp size={16} />
                    </button>
                    <button type="button" onClick={() => move(1)} disabled={i === widgets.order.length - 1} aria-label="Ниже" className="hit-44 flex h-8 w-7 items-center justify-center text-text-secondary disabled:opacity-30">
                      <ChevronDown size={16} />
                    </button>
                  </>
                )}
                <Switch
                  on={on}
                  ariaLabel={WIDGET_LABEL[id].title}
                  onChange={(v) => setWidgets({ ...widgets, on: v ? [...widgets.on, id] : widgets.on.filter((x) => x !== id) })}
                />
              </div>
            )
          })}
        </ListGroup>
      </Sheet>

      {planning && (
        <DayPlanSheet
          open
          onClose={() => {sessionStorage.setItem("review.plan.opened","1");setPlanning(false)}}
          sections={sections}
          planned={plannedIds}
          today={today}
          metaOf={planMeta}
          onSave={({ add, remove }) => {
            sessionStorage.setItem("review.plan.opened","1");setPlanning(false)
            if (add.length) setPlanDate.mutate({ ids: add, date: today }, { onError })
            if (remove.length) setPlanDate.mutate({ ids: remove, date: null }, { onError })
          }}
        />
      )}

      <Sheet anchored open={postponing !== null} onClose={() => setPostponing(null)} title="Перенести срок">
        {postponing && (
          <div className="flex flex-col gap-2 pb-2">
            <p className="truncate text-base text-text-secondary">{postponing.name}</p>
            {[
              { date: today, title: 'На сегодня' },
              { date: addDays(today, 1), title: 'На завтра' },
              { date: nextFriday(today), title: 'На пятницу' },
            ].map((o) => (
              <Button
                key={o.date}
                size="lg"
                className="justify-between"
                onClick={() => postpone(postponing, o.date, formatDueDate(o.date, today).toLowerCase())}
              >
                {o.title}
                <span className="text-sm font-normal text-text-secondary">{formatShortDate(o.date)}</span>
              </Button>
            ))}
          </div>
        )}
      </Sheet>

      {method !== 'none' && <MethodInfoSheet method={method} open={methodInfo} onClose={() => setMethodInfo(false)} />}

    </div>
  )
}
