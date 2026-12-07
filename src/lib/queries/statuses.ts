import {useMemo} from 'react'
import {useNativeTasks} from '../nativeTasks'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../supabaseClient'
import type { Status } from '../types'
import { createPicklistQueries } from './picklist'

const statuses = createPicklistQueries<Status>('statuses', 'label')

export const useStatuses = statuses.useList

export function useTaskStatuses(workspace?:string) {
  const own=useStatuses(), {catalog}=useNativeTasks()
  const data=useMemo(()=>{
    const all=[...(own.data??[]),...catalog.statuses]
    return workspace ? all.filter(s=>s.workspace_id===workspace) : all
  },[own.data,catalog.statuses,workspace])
  return {...own,data}
}
export const useCreateStatus = statuses.useCreate
export const useUpdateStatus = statuses.useUpdate
export const useDeleteStatus = statuses.useDelete
export const useReorderStatuses = statuses.useReorder

export function useSetStatusFinal() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, isFinal }: { id: string; isFinal: boolean }) => {
      const { error } = await supabase.from('statuses').update({ is_final: isFinal }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['statuses'] }),
  })
}
