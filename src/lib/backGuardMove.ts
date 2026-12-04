/**
 * What to do with the guard entry on the history stack, given who wants the
 * back press and whether the page has been touched.
 *
 * The guard is never pushed before the first touch. A browser's back button
 * skips history entries the user never interacted with, so pages can't trap
 * people by stacking entries on load. The entry a guard sits on top of is the
 * one back has to land on for the press to reach the app; pushed at load, that
 * entry has never been touched, back finds nothing to go to, and Firefox on
 * Android leaves an installed app standing on a grey page (Chase, 2026-12-04:
 * the phone's trail showed a back press arriving only after a reload, when an
 * older, touched entry happened to be underneath, and never on a fresh launch).
 * Waiting for the touch means it lands on the page's own entry first.
 */
export type GuardMove = 'push' | 'drop' | 'wait' | 'none'

export function guardMove(s: { claims: number; own: boolean; touched: boolean }): GuardMove {
  if (s.claims > 0) return s.own ? 'none' : s.touched ? 'push' : 'wait'
  return s.own ? 'drop' : 'none'
}
