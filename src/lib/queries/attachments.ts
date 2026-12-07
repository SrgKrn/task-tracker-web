import {useAuth} from '../AuthContext'
import {useNativeTasks} from '../nativeTasks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import type { Attachment } from '../types'

const BUCKET = 'attachments'
/** ссылка на файл живёт час — список перечитывает их раньше, чем они протухнут */
const LINK_TTL_SECONDS = 60 * 60

export type AttachmentWithUrl = Attachment & { url: string | null }

/**
 * Файлы значения группы (его собственные и всех задач с ним) или набора задач.
 * Вместе с каждым файлом — готовая ссылка на открытие: на iPhone окно, открытое
 * после ожидания ответа сервера, браузер блокирует, поэтому ссылку берём заранее.
 */
export function useAttachments(scope: { itemId?: string; taskIds?: string[] }) {
  const taskIds = scope.taskIds ?? []
  const {collaborative}=useNativeTasks()
  const shared=taskIds.some(id=>collaborative.has(id))
  const key = scope.itemId
    ? ['attachments', 'item', scope.itemId, taskIds.length]
    : ['attachments', 'tasks', ...taskIds]
  return useQuery({
    queryKey: key,
    refetchInterval:shared ? 15000 : false,
    enabled: !!scope.itemId || taskIds.length > 0,
    staleTime: (LINK_TTL_SECONDS - 10 * 60) * 1000,
    queryFn: async (): Promise<AttachmentWithUrl[]> => {
      let q = supabase.from('attachments').select('*').order('created_at', { ascending: false })
      if (scope.itemId) {
        // свои файлы значения и файлы его задач
        q = taskIds.length
          ? q.or(`item_id.eq.${scope.itemId},task_id.in.(${taskIds.join(',')})`)
          : q.eq('item_id', scope.itemId)
      } else {
        q = q.in('task_id', taskIds)
      }
      const { data, error } = await q
      if (error) throw error
      const files = ((data ?? []) as Attachment[]).map(f=>({...f,url:f.url && /^https?:\/\//i.test(f.url) ? f.url : null}))
      // у файлов из Google Диска ссылка своя — подписывать нужно только загруженные
      const paths = files.map((f) => f.path).filter((p): p is string => !!p)
      if (paths.length === 0) return files
      const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUrls(paths, shared ? 120 : LINK_TTL_SECONDS)
      if (signError) throw signError
      const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]))
      return files.map((f) => (f.path ? { ...f, url: urlByPath.get(f.path) ?? null } : f))
    },
  })
}

function extensionOf(name: string): string {
  const m = name.match(/\.([a-z0-9]{1,8})$/i)
  return m ? `.${m[1].toLowerCase()}` : ''
}

/**
 * Загрузка. В хранилище файл лежит под случайным именем: кириллицу и пробелы в путях
 * оно не принимает. Настоящее имя — в таблице, с ним файл и показывается.
 */
export function useUploadAttachments() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      files,
      itemId,
      taskId,
      onProgress,
    }: {
      files: File[]
      /** файл значения группы — его база знаний; у файла задачи не задаётся */
      itemId?: string | null
      taskId?: string | null
      onProgress?: (done: number, total: number) => void
    }) => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Нужно войти заново')
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const folder = taskId ? `tasks/${taskId}` : `items/${itemId}`
        const path = `${user.id}/${folder}/${crypto.randomUUID()}${extensionOf(file.name)}`
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, {
          contentType: file.type || 'application/octet-stream',
          upsert: false,
        })
        if (uploadError) throw uploadError
        const { error } = await supabase.from('attachments').insert({
          item_id: taskId ? null : (itemId ?? null),
          task_id: taskId ?? null,
          name: file.name,
          path,
          size: file.size,
          mime: file.type,
        })
        if (error) {
          // запись не легла — не оставляем в хранилище файл, на который ничто не ссылается
          await supabase.storage.from(BUCKET).remove([path])
          throw error
        }
        onProgress?.(i + 1, files.length)
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attachments'] })
      qc.invalidateQueries({ queryKey: ['storage_used'] })
    },
  })
}

export function useDeleteAttachment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: Attachment) => {
      const { error } = await supabase.from('attachments').delete().eq('id', file.id)
      if (error) throw error
      // файл из Диска остаётся на Диске — убираем только ссылку на него
      if (file.path) await supabase.storage.from(BUCKET).remove([file.path])
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attachments'] }),
  })
}

/**
 * Перед удалением задачи — её файлы из хранилища. Строки в таблице уйдут каскадом,
 * а сами файлы база удалить не может: без этого они остались бы лежать никому не нужными.
 */
export async function removeTaskFiles(taskIds: string[]) {
  if (taskIds.length === 0) return
  const { data, error } = await supabase.from('attachments').select('path').in('task_id', taskIds)
  if (error) throw error
  const paths = (data ?? []).map((r: { path: string | null }) => r.path).filter((p): p is string => !!p)
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
}

/** Файлы, выбранные на Google Диске: в задаче или карточке хранится ссылка, а не копия. */
export function useAddDriveFiles() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      files,
      itemId,
      taskId,
    }: {
      files: { id: string; name: string; url: string; mimeType: string; sizeBytes?: number }[]
      itemId?: string | null
      taskId?: string | null
    }) => {
      if (files.length === 0) return
      const { error } = await supabase.from('attachments').insert(
        files.map((f) => ({
          item_id: taskId ? null : (itemId ?? null),
          task_id: taskId ?? null,
          name: f.name,
          drive_file_id: f.id,
          url: f.url,
          mime: f.mimeType,
          size: f.sizeBytes ?? 0,
        })),
      )
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attachments'] }),
  })
}

/** Сколько места заняли свои файлы в хранилище (ссылки на Диск не считаются) — для лимита тарифа. */
export function useStorageUsed() {
  const actor=useAuth().session?.user.id
  return useQuery({
    queryKey: ['storage_used',actor], enabled:!!actor,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('attachments').select('size').eq('user_id',actor!).not('path', 'is', null)
      if (error) throw error
      return ((data ?? []) as { size: number | null }[]).reduce((sum, r) => sum + Number(r.size ?? 0), 0)
    },
  })
}
