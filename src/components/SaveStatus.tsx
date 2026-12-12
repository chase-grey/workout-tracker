import { useState } from 'react'
import { useData } from '../store/DataContext'
import { storage } from '../services/storage'
import { failureHeadline, type SaveFailure } from '../lib/saveFailure'

/**
 * The outbox's standing failure, shown in Settings. Leads with how many writes
 * are waiting and the error itself: when the backend is behind the app, the
 * error is the one line that says what to update, and a Retry that silently
 * gets the same answer looks like a button that does nothing. So a retry that
 * still fails says so, with the time, and a retry that drains the outbox
 * clears the whole panel.
 *
 * A failure that is only the network (issue #80) says the backend couldn't be
 * reached instead of the browser's own words, which name nothing to fix, and
 * when the outbox will try again by itself (lib/saveFailure).
 */
export function SaveStatus() {
  const { saveError, saveErrorKind, nextRetryAt, pendingWrites, refresh } = useData()
  const [retrying, setRetrying] = useState(false)
  const [retriedAt, setRetriedAt] = useState<string | null>(null)
  if (!saveError) return null
  const retry = async () => {
    setRetrying(true)
    try {
      await refresh()
    } finally {
      setRetrying(false)
      setRetriedAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))
    }
  }
  const exportBackup = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(),
      pending: storage.loadQueue(), workouts: storage.loadWorkouts(),
      activeSession: storage.loadActiveSession(), stretch: storage.loadStretch(),
      bodyWeights: storage.loadBodyWeights(), flex: storage.loadFlex(),
      calories: storage.loadCalories(), measurements: storage.loadMeasurements(),
      durations: storage.loadDurations(),
    }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'workout-recovery.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const failure: SaveFailure = { kind: saveErrorKind ?? 'backend', message: saveError }
  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return <aside role="status" className="rounded-xl bg-surface p-3 text-sm text-neutral-300">
    <p>{failureHeadline(failure, pendingWrites, online)}</p>
    {failure.kind === 'backend' && <p className="mt-1 break-words text-xs text-neutral-400">{saveError}</p>}
    {retriedAt && <p className="mt-1 text-xs text-neutral-500">Retried at {retriedAt}. Still failing.</p>}
    {failure.kind === 'network' && nextRetryAt !== null && !retrying &&
      <p className="mt-1 text-xs text-neutral-500">Trying again at {clock(nextRetryAt)}.</p>}
    <div className="mt-2 flex gap-4">
      <button className="underline" disabled={retrying} onClick={retry}>
        {retrying ? 'Retrying…' : 'Retry now'}
      </button>
      <button className="underline" onClick={exportBackup}>Download recovery copy</button>
    </div>
  </aside>
}
