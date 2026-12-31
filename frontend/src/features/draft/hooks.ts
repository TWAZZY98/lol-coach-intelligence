import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState, useSyncExternalStore } from 'react'
import { api, ApiError } from '@/api/client'
import type { DraftEvaluation, PoolOutlook, RecommendationSet, Role, SeriesState, SeriesSummary, Side, TeamSummary } from '@/api/types'

export const useSeriesList = () => useQuery({ queryKey: ['series'], queryFn: () => api.get<SeriesSummary[]>('/series') })
export const useTeams = () => useQuery({ queryKey: ['teams'], queryFn: () => api.get<TeamSummary[]>('/teams') })
export const useSeries = (id: string | undefined) => useQuery({
  queryKey: ['series', id], queryFn: () => api.get<SeriesState>(`/series/${id}`), enabled: !!id,
})

/** Every mutation returns the whole series. A slow response never replaces a newer state. */
export function storeSeries(client: QueryClient, series: SeriesState) {
  client.setQueryData<SeriesState>(['series', series.id], (old) => (old && old.updated_at > series.updated_at ? old : series))
  void client.invalidateQueries({ queryKey: ['series'], exact: true })
}

interface Call { name: string; send: () => Promise<SeriesState> }

/** Runs one change at a time: a second click while one is on its way is dropped, not queued. */
export function useSeriesAction(id: string) {
  const client = useQueryClient()
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const { mutateAsync, isPending, variables } = useMutation({
    mutationFn: (call: Call) => call.send(),
    onSuccess: (series) => storeSeries(client, series),
    onError: (e) => {
      setError(e.message)
      if (e instanceof ApiError && e.status === 409) void client.invalidateQueries({ queryKey: ['series', id] })
    },
  })
  const run = useCallback(async (name: string, send: Call['send']) => {
    if (busy.current) return undefined
    busy.current = true
    setError(null)
    try {
      return await mutateAsync({ name, send })
    } catch {
      return undefined // shown through `error`
    } finally {
      busy.current = false
    }
  }, [mutateAsync])
  const clearError = useCallback(() => setError(null), [])
  return { run, pending: isPending ? variables?.name ?? null : null, error, clearError }
}

/** Panels derived from the board. Keyed by the series version, so any change refetches and undo is instant. */
function useIntel<T>(series: SeriesState, game: number, kind: string, query: Record<string, string | number | string[] | undefined> = {}, enabled = true) {
  return useQuery({
    queryKey: ['draft-intel', series.id, game, kind, series.updated_at, query],
    queryFn: () => api.get<T>(`/series/${series.id}/games/${game}/${kind}`, query),
    enabled, placeholderData: keepPreviousData, staleTime: 60_000, gcTime: 60_000,
  })
}

export const useEvaluation = (series: SeriesState, game: number) => useIntel<DraftEvaluation>(series, game, 'evaluation')
export const usePool = (series: SeriesState, game: number) => useIntel<PoolOutlook>(series, game, 'pool')
export const useRecommendations = (series: SeriesState, game: number,
  { enabled, ...query }: { enabled: boolean; role?: Role; side?: Side; champions?: string[]; limit?: number }) =>
  useIntel<RecommendationSet>(series, game, 'recommendations', query, enabled)

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia?.(query)
      media?.addEventListener('change', notify)
      return () => media?.removeEventListener('change', notify)
    },
    () => window.matchMedia?.(query).matches ?? false,
  )
}
