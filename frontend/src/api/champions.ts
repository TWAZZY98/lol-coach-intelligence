import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { api } from './client'
import type { Champion, ChampionCatalogue } from './types'

export function useChampions() {
  const query = useQuery({
    queryKey: ['champions'],
    queryFn: () => api.get<ChampionCatalogue>('/champions'),
    staleTime: Infinity,
  })
  const byId = useMemo(() => new Map<string, Champion>(query.data?.champions.map((c) => [c.id, c])), [query.data])
  return { ...query, byId, name: (id: string) => byId.get(id)?.name ?? id }
}
