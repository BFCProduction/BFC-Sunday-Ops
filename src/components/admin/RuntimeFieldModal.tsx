import { useState } from 'react'
import { X } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export interface RuntimeField {
  id: number
  label: string
  sort_order: number
  /** null = applies to all service types */
  service_type_slug: string | null
  /** null = not synced to service_records analytics */
  analytics_key: 'service_run_time' | 'message_run_time' | 'stage_flip_time' | null
}

interface Props {
  field?: RuntimeField
  /** Pre-fills service type for new fields; null = all services */
  defaultServiceTypeSlug?: string | null
  /** Pre-fills display order for new fields */
  defaultSortOrder?: number
  onClose: () => void
  onSaved: () => void
}

const SERVICE_OPTIONS = [
  { value: '',            label: 'All Services'     },
  { value: 'sunday-9am',  label: 'Sunday 9:00 AM'   },
  { value: 'sunday-11am', label: 'Sunday 11:00 AM'  },
  { value: 'special',     label: 'Special Events'   },
]

export function RuntimeFieldModal({ field, defaultServiceTypeSlug, defaultSortOrder, onClose, onSaved }: Props) {
  const [label,         setLabel]         = useState(field?.label || '')
  const sortOrder = field?.sort_order ?? defaultSortOrder ?? 0
  const [analyticsKey, setAnalyticsKey] = useState<string>(field?.analytics_key ?? '')
  // service_type_slug: '' → null (all services), else a specific slug
  const [serviceSlug, setServiceSlug] = useState<string>(
    field !== undefined ? (field.service_type_slug ?? '') : (defaultServiceTypeSlug ?? '')
  )
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState('')

  const handleSave = async () => {
    if (!label.trim()) { setError('Label is required'); return }
    setSaving(true)
    // Runtimes are typed in by the crew; the old ProPresenter relay columns
    // (host, port, clock_number, pull_*) are no longer used.
    const payload = {
      label:             label.trim(),
      host:              null,
      sort_order:        sortOrder,
      service_type_slug: serviceSlug || null,
      analytics_key:     analyticsKey || null,
    }
    let err: { message: string } | null = null
    if (field) {
      const result = await supabase.from('runtime_fields').update(payload).eq('id', field.id)
      err = result.error
    } else {
      const result = await supabase.from('runtime_fields').insert(payload)
      err = result.error
    }
    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
    onClose()
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-4">
          <h3 className="text-gray-900 font-bold">{field ? 'Edit Runtime' : 'Add Runtime'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Label *</label>
            <input
              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
              value={label} onChange={e => setLabel(e.target.value)}
              placeholder="e.g. 9am Service Runtime"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Service</label>
            <select
              value={serviceSlug}
              onChange={e => setServiceSlug(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
            >
              {SERVICE_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <p className="text-gray-400 text-xs mt-1">
              Choose which service this runtime appears on. "All Services" shows it everywhere.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
              Analytics Key <span className="text-gray-400 normal-case font-normal">(optional)</span>
            </label>
            <select
              value={analyticsKey}
              onChange={e => setAnalyticsKey(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-gray-900 text-sm focus:outline-none focus:border-accent"
            >
              <option value="">None — not synced to analytics</option>
              <option value="service_run_time">Service Runtime</option>
              <option value="message_run_time">Message Runtime</option>
              <option value="stage_flip_time">Stage Flip Time</option>
            </select>
            <p className="text-gray-400 text-xs mt-1">
              Tag this runtime so its value is written to the analytics record for this service.
            </p>
          </div>

          {error && <p className="text-red-500 text-xs">{error}</p>}

          <div className="flex gap-3 pt-2">
            <button onClick={onClose}
              className="flex-1 py-2.5 bg-gray-100 text-gray-600 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
              Cancel
            </button>
            <button onClick={handleSave} disabled={saving}
              className="flex-1 py-2.5 bg-accent text-accent-ink rounded-xl text-sm font-semibold hover:bg-accent-hover transition-colors disabled:opacity-60">
              {saving ? 'Saving...' : field ? 'Save Changes' : 'Add Runtime'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
