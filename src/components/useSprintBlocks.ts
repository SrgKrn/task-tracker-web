import { useMemo } from 'react'
import { arrangeSubtasks, blockFeatureKey, initialBlockDefinitions, type SavedSubtaskBlock } from '../lib/subtaskView'
import { useWorkflowState } from '../lib/workflowState'
import type { Task } from '../lib/types'

export function useSprintBlocks(parent: Task, tasks: Task[]) {
  const state = useWorkflowState(parent.workspace_id)
  const key = blockFeatureKey(parent.id)
  const stored = state.read<SavedSubtaskBlock[] | null>(key, null)
  const definitions = useMemo(() => stored ?? initialBlockDefinitions(tasks), [stored, tasks])
  const groups = useMemo(() => arrangeSubtasks(tasks, definitions), [tasks, definitions])
  return {
    definitions, groups, custom: stored !== null, ready: state.ready, isError: state.isError,
    reload: state.refetch, revision: state.revisionOf(key),
    save: (next: SavedSubtaskBlock[], revision: number) => state.save(key, next, revision),
  }
}

export type SprintBlocks = ReturnType<typeof useSprintBlocks>
