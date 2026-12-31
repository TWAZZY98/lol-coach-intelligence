import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, vi } from 'vitest'
import { ImportArea } from './ImportArea'

afterEach(() => vi.unstubAllGlobals())

const counts = { source: 'grid', is_sample: false, duplicates: 0, issues: [] }

function open(folder: object, demo = false) {
  const imported: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    let body: unknown = []
    if (url.includes('/imports/grid')) {
      if (init?.method === 'POST') {
        const { event } = JSON.parse(String(init.body)) as { event: string }
        imported.push(event)
        body = { ...counts, dataset_id: event, dataset_name: `GRID: ${event}`, imported: 3, rejected: 1 }
      } else body = folder
    }
    if (url.includes('/health')) body = { status: 'ok', public_demo: demo }
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
  })
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ImportArea /></MemoryRouter></QueryClientProvider>)
  return imported
}

test('imports every event one after the other and adds up the counts', async () => {
  const imported = open({ found: true, events: [{ name: 'Cup A', series: 2 }, { name: 'Cup B', series: 1 }] })
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'GRID' }))
  await user.selectOptions(await screen.findByLabelText('Event'), '*')
  await user.click(screen.getByRole('button', { name: 'Import matches' }))
  expect(await screen.findByText('6 matches imported into 2 GRID datasets')).toBeInTheDocument()
  expect(imported).toEqual(['Cup A', 'Cup B'])
})

test('explains how to get the data when the folder is missing', async () => {
  open({ found: false, events: [] })
  await userEvent.click(screen.getByRole('button', { name: 'GRID' }))
  expect(await screen.findByText(/git clone .*stl-hackathon-2026-grid-starter/)).toBeInTheDocument()
})

test('a public demo explains that imports are off', async () => {
  open({ found: true, events: [] }, true)
  expect(await screen.findByText(/imports are switched off/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'GRID' })).not.toBeInTheDocument()
})
