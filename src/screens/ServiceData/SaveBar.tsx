import type { AutosaveStatus } from '../../lib/useAutosave'

interface SaveBarProps {
  status: AutosaveStatus
  savedAt: Date | null
  error: string
  timezone: string
  label: string
  onSave: () => void
  fullWidth?: boolean
}

/**
 * Save button plus a one-line autosave status. Entries save on their own;
 * the button is there for the satisfying confirm tap and to retry an error.
 */
export function SaveBar({ status, savedAt, error, timezone, label, onSave, fullWidth = false }: SaveBarProps) {
  const savedTime = savedAt?.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: timezone })
  const showSaved = status === 'saved'
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${fullWidth ? 'flex-col items-stretch' : ''}`}>
      <button
        type="button"
        onClick={onSave}
        disabled={status === 'saving'}
        className={`px-8 py-2.5 rounded-lg font-semibold text-sm transition-all ${fullWidth ? 'w-full' : ''} ${
          showSaved
            ? 'bg-emerald-600 text-white'
            : 'bg-accent text-accent-ink hover:bg-accent-hover active:scale-95 disabled:opacity-60'
        }`}
      >
        {status === 'saving' ? 'Saving...' : showSaved ? 'Saved ✓' : label}
      </button>
      <p
        className={`text-xs ${status === 'error' ? 'text-red-600 font-medium' : 'text-gray-400'} ${fullWidth ? 'text-center' : ''}`}
        aria-live="polite"
      >
        {status === 'error'
          ? `Couldn't save: ${error} Tap ${label} to retry.`
          : showSaved && savedTime
            ? `Saved at ${savedTime}`
            : 'Saves automatically as you type'}
      </p>
    </div>
  )
}
