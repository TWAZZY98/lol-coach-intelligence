import clsx from 'clsx'
import { CalendarRange, FileText, LayoutDashboard, Radar, Settings, Swords, Users } from 'lucide-react'
import { NavLink, Outlet } from 'react-router'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/draft', label: 'DraftMaster', icon: Swords },
  { to: '/series', label: 'Series Planner', icon: CalendarRange },
  { to: '/scouting', label: 'MacroScout', icon: Radar },
  { to: '/teams', label: 'Team Intelligence', icon: Users },
  { to: '/reports', label: 'Scouting Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function AppShell() {
  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-raised focus:p-2">Skip to content</a>
      <nav aria-label="Main" className="sticky top-0 flex h-screen w-14 shrink-0 flex-col border-r border-line bg-panel xl:w-48">
        <div className="flex h-12 items-center gap-2 px-4 font-display text-[17px] leading-none font-semibold">
          <span aria-hidden className="flex gap-0.5"><i className="h-4 w-1.5 bg-blue-team" /><i className="h-4 w-1.5 bg-red-team" /></span>
          <span className="hidden xl:inline">Coach Intelligence</span>
        </div>
        <ul className="mt-2 flex flex-col gap-0.5 px-2">
          {NAV.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} end={to === '/'} title={label} className={({ isActive }) => clsx(
                'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors',
                isActive ? 'bg-raised text-ink' : 'text-ink-2 hover:text-ink')}>
                <Icon className="size-4 shrink-0" aria-hidden /><span className="hidden xl:inline">{label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" className="min-w-0 flex-1"><Outlet /></main>
    </div>
  )
}
