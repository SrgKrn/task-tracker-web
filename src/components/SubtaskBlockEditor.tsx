import { useRef, useState } from 'react'
import { matchesSubtask, putSubtaskBlock } from '../lib/subtaskView'
import type { Task } from '../lib/types'
import { Plus, Pencil } from './Icon'
import { Button, fieldClass, Sheet } from './ui'
import type { SprintBlocks } from './useSprintBlocks'

export function NewBlockButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="sub-new-block" aria-label="Создать блок" onClick={onClick}><Plus size={14}/>Блок</button>
}

export function EditBlockButton({ title, onClick }: { title: string; onClick: () => void }) {
  return <button type="button" className="sub-edit-block" aria-label={'Изменить блок «' + title + '»'} title="Изменить блок" onClick={onClick}>
    <Pencil size={14}/>
  </button>
}

export function TaskBlockSelect({ store, value, onChange }: { store: SprintBlocks; value: string; onChange: (value: string) => void }) {
  if (!store.definitions.length) return null
  return <label className="sub-assign-select">Блок
    <select aria-label="Блок новой подзадачи" value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{store.custom ? 'Без блока' : 'По порядку спринта'}</option>
      {store.definitions.map(block => <option key={block.key} value={block.key}>{block.title}</option>)}
    </select>
  </label>
}

interface EditorProps {
  target: string | null
  store: SprintBlocks
  tasks: Task[]
  onClose: () => void
  onSaved: (key: string) => void
}

export function SubtaskBlockEditor({ target, store, tasks, onClose, onSaved }: EditorProps) {
  const [reset, setReset] = useState(0)
  const [busy, setBusy] = useState(false)
  return <Sheet open={target !== null} onClose={() => { if (!busy) onClose() }} title={target === 'new' ? 'Новый блок' : 'Изменить блок'}>
    {target !== null && (store.ready
      ? <BlockForm key={target + ':' + reset} target={target} store={store} tasks={tasks} busy={busy} setBusy={setBusy}
          onClose={onClose} onSaved={onSaved} reset={() => setReset(value => value + 1)}/>
      : <div role="status" className="text-sm text-text-secondary">
          {store.isError ? <><p>Не удалось загрузить блоки.</p><Button onClick={() => void store.reload()}>Повторить</Button></> : 'Загружаем блоки…'}
        </div>)}
  </Sheet>
}

function BlockForm({ target, store, tasks, busy, setBusy, onClose, onSaved, reset }: {
  target: string; store: SprintBlocks; tasks: Task[]; busy: boolean; setBusy: (value: boolean) => void
  onClose: () => void; onSaved: (key: string) => void; reset: () => void
}) {
  const creating = target === 'new'
  const [base] = useState(() => {
    const block = store.definitions.find(item => item.key === target)
    return { key: block?.key ?? crypto.randomUUID(), revision: store.revision, block, definitions: store.definitions }
  })
  const [title, setTitle] = useState(base.block?.title ?? '')
  const [selected, setSelected] = useState(() => new Set(base.block?.taskIds))
  const [query, setQuery] = useState('')
  const [removing, setRemoving] = useState(false)
  const saving = useRef(false)
  const stale = store.revision !== base.revision
  const name = title.trim()
  const duplicate = base.definitions.some(b => b.key !== base.key && b.title.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'))
  const reserved = name.toLocaleLowerCase('ru') === 'без блока'
  const missing = !creating && !base.block
  const owner = new Map<string, string>()
  for (const block of base.definitions) for (const id of block.taskIds) owner.set(id, block.title)
  const disabled = busy || stale || missing || (!removing && (!name || duplicate || reserved))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (disabled || saving.current) return
    saving.current = true
    setBusy(true)
    try {
      const next = removing ? base.definitions.filter(b => b.key !== base.key)
        : putSubtaskBlock(base.definitions, { key: base.key, title: name, taskIds: [...selected] })
      if (await store.save(next, base.revision)) { onSaved(base.key); onClose() }
    } finally { saving.current = false; setBusy(false) }
  }
  if (missing) return <p role="status">Блок уже удалён. <Button onClick={onClose}>Закрыть</Button></p>
  return <form className="sub-block-form" onSubmit={submit}>
    {removing ? <p>Убрать блок «{base.block?.title}»? Его подзадачи останутся в этом спринте.</p> : <>
      <label className="grid gap-1 text-sm text-text-secondary">Название блока
        <input autoFocus className={fieldClass} value={title} maxLength={120} required onChange={e => setTitle(e.target.value)}/>
      </label>
      {(duplicate || reserved) && <p role="alert" className="text-sm text-danger-text">{duplicate ? 'Блок с таким названием уже есть.' : 'Это название используется для задач без блока.'}</p>}
      {tasks.length > 0 ? <fieldset className="min-w-0">
        <legend className="mb-1 text-sm font-medium">Подзадачи в блоке</legend>
        {tasks.length > 6 && <input type="search" className={fieldClass} aria-label="Найти подзадачи для блока"
          placeholder="Найти подзадачу" value={query} onChange={e => setQuery(e.target.value)}/>}
        <div className="sub-block-picks">
          {tasks.map((task, index) => matchesSubtask(task, query) && <label key={task.id}>
            <input type="checkbox" checked={selected.has(task.id)} onChange={e => {
              const next = new Set(selected)
              if (e.target.checked) next.add(task.id)
              else next.delete(task.id)
              setSelected(next)
            }}/>
            <span><span className="sub-pick-index">{index + 1}</span> {task.name}
              {owner.has(task.id) && <small>{owner.get(task.id)}</small>}
            </span>
          </label>)}
          {query && !tasks.some(task => matchesSubtask(task, query)) && <p className="p-2 text-sm text-text-secondary">Ничего не найдено</p>}
        </div>
      </fieldset> : <p className="text-sm text-text-secondary">Подзадачи можно добавить в блок позже.</p>}
    </>}
    {stale && <div role="alert" className="text-sm text-text-secondary">Блоки изменились после открытия.
      <Button disabled={busy} onClick={reset}>Загрузить изменения</Button>
    </div>}
    <div className="flex items-center justify-between gap-2">
      {!creating && !removing && <Button variant="ghost" disabled={busy || stale} onClick={() => setRemoving(true)}>Убрать блок</Button>}
      <div className="ml-auto flex gap-2">
        <Button type="button" disabled={busy} onClick={removing ? () => setRemoving(false) : onClose}>Отмена</Button>
        <Button type="submit" variant={removing ? 'danger' : 'primary'} disabled={disabled}>
          {busy ? 'Сохраняем…' : removing ? 'Убрать блок' : creating ? 'Создать блок' : 'Сохранить'}
        </Button>
      </div>
    </div>
  </form>
}
