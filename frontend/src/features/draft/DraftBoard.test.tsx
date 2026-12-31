import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Recommendation, SeriesState } from '@/api/types'
import { DraftBoard } from './DraftBoard'
import { SuggestionRow } from './Suggestions'
import { catalogue, lock, makeChampion, makeGame, makeSeries, mockApi, renderApp } from './testing'

const champions = [makeChampion('Ahri'), makeChampion('Jax', { roles: { TOP: 1 }, damage_type: 'PHYSICAL' }), makeChampion('Zed'), makeChampion('Vi', { roles: { JUNGLE: 1 } })]
const empty = { side: 'BLUE', action: 'BAN', open_roles: [], items: [], opponent_used: false, opponent_name: null, opponent_is_sample: false, method: '' }

async function open(game = makeGame({ actions: ['Vi'], unavailable: [lock('Vi', 'BANNED'), lock('Zed', 'FEARLESS_PICK')] }), routes: Record<string, unknown> = {}) {
  const series: SeriesState = makeSeries([game])
  const sent = mockApi({ '/champions': catalogue(champions), '/teams': [], '/recommendations': empty, '/actions': series, ...routes })
  renderApp(<DraftBoard series={series} game={game} />)
  const grid = await screen.findByRole('group', { name: 'Champions' })
  await within(grid).findByRole('button', { name: 'Ahri' })
  return { sent, grid: within(grid), user: userEvent.setup(), posts: () => sent.filter((s) => s.method === 'POST') }
}

it('does not select an unavailable champion and says why on hover, on focus and to screen readers', async () => {
  const { grid, user, posts } = await open()
  const zed = grid.getByRole('button', { name: 'Zed, unavailable. Played in game 1 by Cinder Jackals' })
  expect(zed).toHaveAttribute('aria-disabled', 'true')
  await user.hover(zed)
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Played in game 1 by Cinder Jackals')
  await user.dblClick(zed)
  expect(zed).toHaveAttribute('aria-pressed', 'false')
  expect(posts()).toHaveLength(0)
  expect(screen.getByRole('tooltip')).toBeInTheDocument()

  await user.unhover(zed)
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())
  grid.getByRole('button', { name: 'Jax' }).focus()
  await user.keyboard('{ArrowRight}'.repeat(2))
  expect(zed).toHaveFocus()
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Played in game 1 by Cinder Jackals')
  expect(grid.getByRole('button', { name: /^Vi, unavailable. Banned this game/ })).toBeInTheDocument()
})

it('locks in the selected champion with the step it was meant for', async () => {
  const { grid, user, posts } = await open()
  await user.click(grid.getByRole('button', { name: 'Ahri' }))
  expect(posts()).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Ban Ahri' }))
  await waitFor(() => expect(posts()).toHaveLength(1))
  expect(posts()[0]).toMatchObject({ url: '/api/v1/series/s1/games/1/actions', body: { champion_id: 'Ahri', expected_step: 1 } })
})

it('commits once on a double-click', async () => {
  const { grid, user, posts } = await open()
  await user.dblClick(grid.getByRole('button', { name: 'Jax' }))
  await waitFor(() => expect(posts()).toHaveLength(1))
})

it('can be driven from the search box', async () => {
  const { user, posts } = await open()
  await user.keyboard('/ja{Enter}')
  expect(screen.getByRole('button', { name: 'Ban Jax' })).toBeEnabled()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(posts()[0]?.body).toEqual({ champion_id: 'Jax', expected_step: 1 }))
})

it('shows the message of a refused action', async () => {
  const refused = new Response(JSON.stringify({ code: 'STALE_STEP', message: 'The draft has moved on. Refresh and try again.' }), { status: 409 })
  const { grid, user } = await open(undefined, { '/actions': refused })
  await user.dblClick(grid.getByRole('button', { name: 'Ahri' }))
  expect(await screen.findByText('The draft has moved on. Refresh and try again.')).toBeInTheDocument()
})

it('filters by role and hides locked champions', async () => {
  const { grid, user } = await open()
  await user.click(screen.getByLabelText('Hide locked'))
  expect(grid.queryByRole('button', { name: /Zed/ })).not.toBeInTheDocument()
  await user.click(within(screen.getByRole('group', { name: 'Role' })).getByRole('button', { name: 'Top' }))
  expect(grid.getAllByRole('button').map((b) => b.getAttribute('data-champion'))).toEqual(['Jax'])
})

it('shows red on turn first when red has first pick', async () => {
  await open(makeGame({ firstPick: 'RED' }))
  expect(screen.getByRole('region', { name: 'Draft order' })).toHaveTextContent('Cinder Jackals to ban')
  expect(screen.getByRole('listitem', { name: '1. Red ban: on turn' })).toHaveAttribute('aria-current', 'step')
})

it('does not show a number for a part of the score without information', () => {
  mockApi({ '/champions': catalogue(champions) })
  const item: Recommendation = {
    champion_id: 'Ahri', role: 'MID', score: 61, reasons: ['Main role'], warnings: [], composition_before: null, composition_after: 60,
    parts: [
      { key: 'role_fit', label: 'Role fit', score: 88, weight: 0.4, informed: true, explanation: '' },
      { key: 'synergy', label: 'Synergy', score: 50, weight: 0.6, informed: false, explanation: 'No allied picks yet' },
    ],
  }
  const nothing = () => {}
  renderApp(<ul><SuggestionRow item={item} rank={1} expanded selected={false} compared={false} compareFull={false} onSelect={nothing} onCommit={nothing} onCompare={nothing} /></ul>)
  expect(within(screen.getByRole('row', { name: /Role fit/ })).getByText('88')).toBeInTheDocument()
  const unknown = within(screen.getByRole('row', { name: /Synergy/ }))
  expect(unknown.getByText('No information yet')).toBeInTheDocument()
  expect(unknown.queryByText('50')).not.toBeInTheDocument()
})
