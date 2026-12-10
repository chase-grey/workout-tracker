import { useEffect, useRef } from 'react'
import { useBackGuard } from '../lib/useBackGuard'
import { dragFollows, sheetDragCloses, sheetDragOffset, type SheetDrag } from '../lib/sheetSwipe'

/**
 * The bar at the top of a bottom sheet, and the two ways out of a sheet that
 * need no reach for a button: dragging the bar down, and Android back.
 *
 * It is the first child of the sheet's panel and moves that panel with the
 * finger. Every sheet wears one (Chase, 2026-12-04), which is also what makes
 * every sheet answer back: a sheet that never claimed the press let it fall
 * through to the app, which went to Today and left the sheet standing.
 * `sheets.test.ts` fails on a sheet without one.
 *
 * It stays at the top of a sheet that scrolls (Chase, 2026-12-09), over the
 * rows passing under it, in the panel's own colour.
 *
 * A finger is followed by touch events, and each move is cancelled so the
 * browser never pans the sheet instead (`lib/sheetSwipe.dragFollows`). On the
 * phone `touch-action` alone did not hold it: the pan took the gesture, the
 * pointer was cancelled, and the bar was drawn and did nothing (issue #74). A
 * mouse or a pen is followed by pointer events.
 *
 * `onBack` is for a sheet with a step of its own to take back first (a chat
 * open over the list of them); it defaults to closing.
 */
export function SheetHandle({ onClose, onBack = onClose }: { onClose: () => void; onBack?: () => void }) {
  useBackGuard(true, onBack)
  const bar = useRef<HTMLDivElement>(null)
  const drag = useRef<(SheetDrag & { id: number }) | null>(null)
  const closing = useRef(0)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => () => window.clearTimeout(closing.current), [])

  const panel = () => bar.current?.parentElement ?? null
  const settle = (to: string, ms: number) => {
    const el = panel()
    if (!el) return
    el.style.transition = `transform ${ms}ms ease-out`
    el.style.transform = to
  }
  const begin = (id: number, y: number) => {
    drag.current = { id, y, at: performance.now() }
    const el = panel()
    if (el) el.style.transition = 'none'
  }
  const move = (id: number, y: number) => {
    const d = drag.current
    const el = panel()
    if (!d || d.id !== id || !el) return
    el.style.transform = `translateY(${sheetDragOffset(d, y)}px)`
  }
  const finish = (id: number, y: number, cancelled: boolean) => {
    const d = drag.current
    if (!d || d.id !== id) return
    drag.current = null
    if (sheetDragCloses(d, y, performance.now(), cancelled)) {
      settle('translateY(100%)', 160)
      closing.current = window.setTimeout(() => {
        close.current()
        // A sheet that stays up after being asked to close is put back.
        closing.current = window.setTimeout(() => settle('', 0), 50)
      }, 160)
    } else settle('', 160)
  }
  // Kept current for the native listeners, which are added once.
  const touch = useRef({ begin, move, finish })
  touch.current = { begin, move, finish }

  // Native, not React's: a touchmove has to be cancellable (passive: false) to
  // stop the browser's pan, and React listens passively.
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const TOUCH = -1
    const at = (e: TouchEvent) => {
      const t = e.changedTouches[0]
      return t ? t.clientY : 0
    }
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return
      touch.current.begin(TOUCH, at(e))
    }
    const moved = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault()
      touch.current.move(TOUCH, at(e))
    }
    const ended = (e: TouchEvent) => touch.current.finish(TOUCH, at(e), false)
    const cancelled = (e: TouchEvent) => touch.current.finish(TOUCH, at(e), true)
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', moved, { passive: false })
    el.addEventListener('touchend', ended)
    el.addEventListener('touchcancel', cancelled)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', moved)
      el.removeEventListener('touchend', ended)
      el.removeEventListener('touchcancel', cancelled)
    }
  }, [])

  return (
    <div
      ref={bar}
      aria-hidden
      className="sheet-handle sticky -top-4 z-40 bg-inherit -mx-4 -mt-4 mb-1 flex h-8 shrink-0 cursor-grab touch-none items-center justify-center"
      onPointerDown={(e) => {
        // Not a hold on the card underneath, nor a tap on the session.
        e.stopPropagation()
        if (dragFollows(e.pointerType) === 'touch') return
        // Capture keeps the drag when the pointer leaves the bar; without it
        // (a pointer the browser no longer knows) the drag still starts.
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // nothing to do
        }
        begin(e.pointerId, e.clientY)
      }}
      onPointerMove={(e) => {
        if (dragFollows(e.pointerType) === 'pointer') move(e.pointerId, e.clientY)
      }}
      onPointerUp={(e) => {
        if (dragFollows(e.pointerType) === 'pointer') finish(e.pointerId, e.clientY, false)
      }}
      onPointerCancel={(e) => {
        if (dragFollows(e.pointerType) === 'pointer') finish(e.pointerId, e.clientY, true)
      }}
    >
      <span className="h-1 w-10 rounded-full bg-neutral-600" />
    </div>
  )
}
