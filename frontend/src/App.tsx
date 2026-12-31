import { createBrowserRouter, Navigate } from 'react-router'
import { AppShell } from '@/components/AppShell'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { DraftPage } from '@/features/draft/DraftPage'
import { ReportPage } from '@/features/reports/ReportPage'
import { ReportsPage } from '@/features/reports/ReportsPage'
import { ScoutingPage } from '@/features/scouting/ScoutingPage'
import { SeriesPage } from '@/features/series/SeriesPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { TeamPage } from '@/features/teams/TeamPage'
import { TeamsPage } from '@/features/teams/TeamsPage'

export const router = createBrowserRouter([
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <DashboardPage /> },
      { path: '/draft', element: <DraftPage /> },                       // opens or starts a series
      { path: '/draft/:seriesId/:game?', element: <DraftPage /> },
      { path: '/series', element: <SeriesPage /> },                     // ?opponent=<teamId> preselects an opponent
      { path: '/scouting', element: <ScoutingPage /> },                 // ?team=<teamId>
      { path: '/teams', element: <TeamsPage /> },
      { path: '/teams/:teamId', element: <TeamPage /> },
      { path: '/reports', element: <ReportsPage /> },
      { path: '/reports/:reportId', element: <ReportPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
