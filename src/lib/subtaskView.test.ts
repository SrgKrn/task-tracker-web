import { describe, expect, it } from 'vitest'
import { arrangeSubtasks, initialBlockDefinitions, matchesSubtask, previewSubtasks, putSubtaskBlock, subtaskBlocks, UNASSIGNED } from './subtaskView'
import type { Task } from './types'

function row(id: string, name: string, changes: Partial<Task> = {}) {
  return { id, name, description: '', end_date: null, status_id: null, ...changes } as Task
}
const done = (task: Task) => task.status_id === 'closed'

describe('свои блоки', () => {
  const tasks = [row('a', 'Встреча'), row('b', 'Встреча'), row('c', 'Отчёт')]
  const first = { key: 'first', title: 'Подготовка', taskIds: ['a', 'b'] }
  const second = { key: 'second', title: 'Сдача', taskIds: [] }
  it('показывает пустой блок до первой задачи и любой короткий список целиком', () => {
    expect(initialBlockDefinitions([])).toEqual([])
    expect(initialBlockDefinitions(tasks)).toEqual([])
    expect(arrangeSubtasks([], [second])).toEqual([{ key: 'second', title: 'Сдача', tasks: [] }])
    expect(arrangeSubtasks(tasks, [second]).at(-1)?.tasks).toEqual(tasks)
  })
  it('переносит по идентификатору, сохраняет порядок и не дублирует строки с одинаковыми именами', () => {
    const blocks = putSubtaskBlock([first, second], { ...second, title: 'Проверка', taskIds: ['b'] })
    expect(blocks.map(b => b.taskIds)).toEqual([['a'], ['b']])
    expect(first.taskIds).toEqual(['a', 'b'])
    expect(arrangeSubtasks(tasks, blocks).map(b => b.tasks)).toEqual([[tasks[0]], [tasks[1]], [tasks[2]]])
    expect(arrangeSubtasks(tasks, blocks.slice(1)).find(b => b.key === UNASSIGNED)?.tasks).toEqual([tasks[0], tasks[2]])
  })
  it('не показывает удалённую или перемещённую в другой спринт подзадачу по старой привязке', () => {
    expect(arrangeSubtasks(tasks.slice(1), [first])[0].tasks).toEqual([tasks[1]])
    expect(putSubtaskBlock([], second)).toEqual([second])
  })
})

describe('короткий состав спринта', () => {
  it('показывает текущий таймер, затем срок, сохраняя исходный порядок при равенстве', () => {
    const tasks = [
      row('z', 'Без даты'), row('c', 'Позже', { end_date: '2027-01-03' }),
      row('b', 'Первая', { end_date: '2027-01-01' }), row('a', 'Вторая', { end_date: '2027-01-01' }),
      row('closed', 'Готовая', { end_date: '2026-12-01', status_id: 'closed' }),
    ]
    expect(previewSubtasks(tasks, 'z', done, '').map(t => t.id)).toEqual(['z', 'b', 'a'])
    expect(tasks.map(t => t.id)).toEqual(['z', 'c', 'b', 'a', 'closed'])
  })

  it('ищет по названию и описанию среди всех строк до сокращения списка', () => {
    const tasks = ['один', 'два', 'три', 'четыре'].map(name => row(name, name))
    tasks.push(row('match', 'Расчёт', { description: 'Проверили прибыль', status_id: 'closed' }))
    expect(matchesSubtask(tasks[4], 'ПРИБЫЛЬ расчет')).toBe(true)
    expect(previewSubtasks(tasks, 'один', done, 'прибыль').map(t => t.id)).toEqual(['match'])
  })
})

describe('блоки спринта', () => {
  it('различает вехи, сохраняет повторы и весь исходный состав', () => {
    const tasks = ['Бриф', 'Расчёт ABC XYZ', 'Встреча', 'Модель юнит-экономики', 'Встреча', 'Подготовка итоговой презентации', 'Сдача']
      .map((name, i) => row(String(i), name))
    const blocks = subtaskBlocks(tasks)
    expect(blocks.map(b => b.title)).toEqual(['Бриф и данные', 'Портфель и рынок', 'Экономика и процессы', 'Защита и сдача'])
    expect(blocks.flatMap(b => b.tasks)).toEqual(tasks)
  })

  it('делит произвольный план на последовательные диапазоны без потерь', () => {
    const tasks = Array.from({ length: 27 }, (_, i) => row(String(i), 'Встреча'))
    const groups = subtaskBlocks(tasks)
    expect(groups.map(b => b.tasks.length)).toEqual([7, 7, 7, 6])
    expect(groups.flatMap(b => b.tasks)).toEqual(tasks)
    expect(subtaskBlocks([])).toEqual([])
  })
})
