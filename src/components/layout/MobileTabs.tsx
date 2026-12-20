import { ClipboardCheck, AlertTriangle, BarChart2, ListOrdered, FolderOpen, Clock } from 'lucide-react'

type Screen = 'home' | 'dashboard' | 'checklist' | 'issues' | 'data' | 'settings' | 'docs' | 'workbooks' | 'rundown' | 'schedule'

interface MobileTabsProps {
  active: Screen
  setActive: (s: Screen) => void
  issueCount: number
  includeInAnalytics?: boolean
}

// Six tabs with one-word labels so they fit a small phone. Home is the BFC
// Production logo in the header. Desktop (Sidebar) uses the full names.
const tabs = [
  { id: 'dashboard'  as Screen, label: 'Service',    icon: ListOrdered     },
  { id: 'schedule'   as Screen, label: 'Schedule',   icon: Clock           },
  { id: 'docs'       as Screen, label: 'Docs',       icon: FolderOpen      },
  { id: 'checklist'  as Screen, label: 'Checklist',  icon: ClipboardCheck  },
  { id: 'issues'     as Screen, label: 'Issues',     icon: AlertTriangle   },
  { id: 'data'       as Screen, label: 'Data',       icon: BarChart2       },
]

export function MobileTabs({ active, setActive, issueCount, includeInAnalytics = true }: MobileTabsProps) {
  const visibleTabs = tabs.filter(tab => tab.id !== 'data' || includeInAnalytics)
  return (
    <div
      className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white flex justify-center"
      style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
    >
      <nav
        className="flex items-start justify-around w-[calc(100%-16px)] max-w-md rounded-full px-2 py-2"
        style={{
          background: 'var(--frame)',
          boxShadow: '0 4px 24px rgba(0,0,0,0.18), 0 1.5px 6px rgba(0,0,0,0.12)',
        }}
      >
        {visibleTabs.map(tab => {
          const Icon = tab.icon
          const isActive = active === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setActive(tab.id)}
              className="flex flex-col items-center relative min-w-0 flex-1 px-1 py-1"
            >
              <Icon
                className={`w-5 h-5 ${isActive ? 'text-white' : 'text-gray-500'}`}
                strokeWidth={isActive ? 2.2 : 1.8}
              />
              <span className={`max-w-full text-center leading-tight text-xs font-medium mt-0.5 ${isActive ? 'text-white' : 'text-gray-500'}`}>
                {tab.label}
              </span>
              {isActive && (
                <span className="mt-0.5 w-1 h-1 rounded-full bg-white" />
              )}
              {!isActive && <span className="mt-0.5 w-1 h-1" />}
              {tab.id === 'issues' && issueCount > 0 && (
                <span className="absolute top-0.5 right-1.5 bg-red-600 text-white text-[11px] font-bold rounded-full px-1 pulse">
                  {issueCount}
                </span>
              )}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
