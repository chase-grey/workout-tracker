import { useState } from 'react'
import { useData } from '../../store/DataContext'
import { SheetHandle } from '../../components/SheetHandle'

/** `scale` and `bodyFat` say which of the two fields this person can fill in (see lib/profile). */
export function WeightLogSheet({
  scale,
  bodyFat: showBodyFat,
  onClose,
}: {
  scale: boolean
  bodyFat: boolean
  onClose: () => void
}) {
  const { logBodyWeight, logMeasurement } = useData()
  const [value, setValue] = useState('')
  const [bodyFat, setBodyFat] = useState('')
  const hasWeight = value.trim() !== ''
  const hasBodyFat = bodyFat.trim() !== ''
  const bf = Number(bodyFat)
  const bfValid = !hasBodyFat || (Number.isFinite(bf) && bf > 0 && bf < 100)
  const n = Number(value)
  const weightValid = !hasWeight || (Number.isFinite(n) && n > 0)
  const valid = (hasWeight || hasBodyFat) && weightValid && bfValid

  const save = () => {
    if (!valid) return
    if (hasWeight) void logBodyWeight(n)
    if (hasBodyFat) void logMeasurement({ bodyFatPct: bf })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/60" onClick={onClose}>
      <div
        className="w-full rounded-t-3xl bg-surface p-5 pb-8"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}
      >
        <SheetHandle onClose={onClose} />
        <h2 className="mb-4 text-lg font-bold">log body measurement</h2>
        <div className={`grid gap-3 ${scale && showBodyFat ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {scale && (
            <label className="min-w-0 text-xs text-neutral-400">
              weight (lbs)
              <input
                autoFocus
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="mt-1 min-h-[52px] w-full rounded-xl bg-surface-2 px-3 text-center text-2xl tabular-nums focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
          )}
          {showBodyFat && (
            <label className="min-w-0 text-xs text-neutral-400">
              body fat %
              <input
                autoFocus={!scale}
                type="number"
                inputMode="decimal"
                min="0.1"
                max="99.9"
                step="any"
                value={bodyFat}
                onChange={(e) => setBodyFat(e.target.value)}
                aria-invalid={!bfValid}
                className="mt-1 min-h-[52px] w-full rounded-xl bg-surface-2 px-3 text-center text-2xl tabular-nums focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
          )}
        </div>
        {!bfValid && <p className="mt-2 text-sm text-red-400">enter a body fat percentage between 0 and 100.</p>}
        <button
          onClick={save}
          disabled={!valid}
          className="mt-4 min-h-[52px] w-full rounded-2xl bg-accent text-lg font-bold text-on-accent disabled:opacity-30"
        >
          save
        </button>
      </div>
    </div>
  )
}
