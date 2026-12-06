import type { Task } from './types'

export const COMPACT_SPRINT_LIMIT = 6
const PREVIEW_SIZE = 3

export function matchesSubtask(task: Task, query: string) {
  const normalize = (value: string) => value.toLocaleLowerCase('ru').replace(/ё/g, 'е')
  const text = normalize(task.name + ' ' + (task.description ?? ''))
  return normalize(query.trim()).split(/\s+/).every(word => text.includes(word))
}

/** При равном сроке сохраняется порядок спринта, в том числе установленный вручную. */
export function previewSubtasks(tasks: Task[], runningId: string | undefined, done: (task: Task) => boolean, query: string) {
  const matches = query ? tasks.filter(task => matchesSubtask(task, query)) : tasks
  const available = query ? matches : matches.filter(task => !done(task) || task.id === runningId)
  return [...available].sort((a, b) =>
    Number(b.id === runningId) - Number(a.id === runningId) ||
    (a.end_date ?? '9999').localeCompare(b.end_date ?? '9999')
  ).slice(0, PREVIEW_SIZE)
}

export interface SubtaskBlock {
  key: string
  title: string
  tasks: Task[]
}

export interface SavedSubtaskBlock {
  key: string
  title: string
  taskIds: string[]
}

export const UNASSIGNED = 'unassigned'
export const blockFeatureKey = (parentId: string) => 'subtask-blocks.' + parentId

/** До первой правки длинного списка сохраняем представление из 0.76. Короткий список начинается без блоков. */
export function initialBlockDefinitions(tasks: Task[]): SavedSubtaskBlock[] {
  if (tasks.length <= COMPACT_SPRINT_LIMIT) return []
  return subtaskBlocks(tasks).map(({ key, title, tasks: children }) => ({ key, title, taskIds: children.map(task => task.id) }))
}

export function arrangeSubtasks(tasks: Task[], definitions: SavedSubtaskBlock[]): SubtaskBlock[] {
  const groups = definitions.map(({ key, title }) => ({ key, title, tasks: [] as Task[] }))
  const byTask = new Map<string, SubtaskBlock>()
  definitions.forEach((definition, index) => {
    for (const id of definition.taskIds) byTask.set(id, groups[index])
  })
  const rest: SubtaskBlock = { key: UNASSIGNED, title: 'Без блока', tasks: [] }
  for (const task of tasks) (byTask.get(task.id) ?? rest).tasks.push(task)
  return rest.tasks.length ? [...groups, rest] : groups
}

/** Одна запись перемещает выбранные строки из старых блоков и сохраняет имя и состав нового. */
export function putSubtaskBlock(blocks: SavedSubtaskBlock[], edited: SavedSubtaskBlock): SavedSubtaskBlock[] {
  const selected = new Set(edited.taskIds)
  const next = blocks.map(block => block.key === edited.key ? edited : ({
    ...block, taskIds: block.taskIds.filter(id => !selected.has(id)),
  }))
  if (!blocks.some(block => block.key === edited.key)) next.push(edited)
  return next
}

/** Для плана аудита границы задают вехи в самом плане. При отсутствии вех показываем диапазоны строк. */
export function subtaskBlocks(tasks: Task[]): SubtaskBlock[] {
  const milestones = [
    { title: 'Портфель и рынок', starts: /расч[её]т.*(?:abc|авс).*(?:xyz|rfm)/i },
    { title: 'Экономика и процессы', starts: /(?:формирование|расч[её]т|модель).*юнит[ -]экономик/i },
    { title: 'Защита и сдача', starts: /(?:сборка|подготовка).*итоговой презентации/i },
  ]
  const boundaries = [0, ...milestones.map(({ starts }) => tasks.findIndex(task => starts.test(task.name)))]
  if (boundaries.every((start, i) => !i || start > boundaries[i - 1]) &&
      tasks.slice(0, boundaries[1]).some(task => /бриф/i.test(task.name))) {
    const titles = ['Бриф и данные', ...milestones.map(m => m.title)]
    return boundaries.map((start, i) => ({
      key: tasks[start].id, title: titles[i], tasks: tasks.slice(start, boundaries[i + 1]),
    }))
  }
  const groups: SubtaskBlock[] = []
  for (let start = 0; start < tasks.length; start += 7) {
    const rows = tasks.slice(start, start + 7)
    groups.push({ key: rows[0].id, title: 'Подзадачи ' + (start + 1) + '–' + (start + rows.length), tasks: rows })
  }
  return groups
}
