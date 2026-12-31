import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Schemas } from '@/api/client'
import type {
  ClusterResult, DatasetInfo, ImportResult, ReportSummary, ScoutingReport, SeriesSummary, SourceInfo, TeamProfile, TeamSummary,
} from '@/api/types'

export const SAMPLE_OPPONENT = 'sample-cinder-jackals'

export function useDebounced<T>(value: T, delay = 200) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

export const useTeams = (search = '', enabled = true) => useQuery({
  queryKey: ['teams', 'list', search],
  queryFn: () => api.get<TeamSummary[]>('/teams', { search }),
  placeholderData: (previous) => previous,
  enabled,
})

export const useProfile = (teamId: string | null | undefined) => useQuery({
  queryKey: ['teams', 'profile', teamId],
  queryFn: () => api.get<TeamProfile>(`/teams/${encodeURIComponent(teamId!)}/profile`),
  enabled: !!teamId,
})

export const useClusters = (sample: boolean) => useQuery({
  queryKey: ['teams', 'clusters', sample],
  queryFn: () => api.get<ClusterResult>('/teams/clusters', { sample }),
})

export const useReports = () => useQuery({ queryKey: ['reports', 'list'], queryFn: () => api.get<ReportSummary[]>('/reports') })

export const useReport = (id: string) => useQuery({
  queryKey: ['reports', 'one', id],
  queryFn: () => api.get<ScoutingReport>(`/reports/${encodeURIComponent(id)}`),
})

/** Drafts change on other pages, so the list is always read again when a page opens. */
export const useSeriesList = () => useQuery({
  queryKey: ['series', 'list'], queryFn: () => api.get<SeriesSummary[]>('/series'), staleTime: 0,
})

/** True on a hosted copy that shows sample teams only. */
export const usePublicDemo = () => useQuery({
  queryKey: ['health'], queryFn: () => api.get<Schemas['Health']>('/health'), staleTime: Infinity,
}).data?.public_demo ?? false

export const useSources = () => useQuery({ queryKey: ['sources'], queryFn: () => api.get<SourceInfo[]>('/sources') })
export const useDatasets = () => useQuery({ queryKey: ['datasets'], queryFn: () => api.get<DatasetInfo[]>('/datasets') })

export const useGridFolder = () => useQuery({ queryKey: ['grid'], queryFn: () => api.get<Schemas['GridFolder']>('/imports/grid'), staleTime: 0 })

export function useSaveTeam() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, saved }: { id: string; saved: boolean }) =>
      api.put<TeamSummary>(`/teams/${encodeURIComponent(id)}/saved`, { saved }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['teams'] }),
  })
}

export function useCreateReport() {
  const client = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: (teamId: string) => api.post<ScoutingReport>(`/teams/${encodeURIComponent(teamId)}/reports`),
    onSuccess: (report) => {
      client.setQueryData(['reports', 'one', report.id], report)
      void client.invalidateQueries({ queryKey: ['reports', 'list'] })
      void navigate(`/reports/${report.id}`)
    },
  })
}

export function useDeleteReport(onDone?: () => void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/reports/${encodeURIComponent(id)}`),
    onSuccess: () => {
      onDone?.()
      void client.invalidateQueries({ queryKey: ['reports', 'list'] })
    },
  })
}

/** Matches feed every page except the champion list. */
function useRefreshAll() {
  const client = useQueryClient()
  return () => Promise.all(['teams', 'datasets', 'reports', 'series'].map((key) => client.invalidateQueries({ queryKey: [key] })))
}

export function useImport<T>(send: (input: T) => Promise<ImportResult>) {
  const refresh = useRefreshAll()
  return useMutation({ mutationFn: send, onSuccess: () => { void refresh() } })
}

export const loadSample = () => api.post<ImportResult>('/imports/sample')

export function useDeleteDataset() {
  const refresh = useRefreshAll()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/datasets/${encodeURIComponent(id)}`),
    onSuccess: () => { void refresh() },
  })
}
