/**
 * The plan rules in force on this device, held where pure logic can read them.
 *
 * The week's stretch goal is read by date alone from a dozen modules (see
 * lib/profileStore, which is why the profile is held the same way), and a daily
 * routine's days are part of it. DataContext keeps this in step with Settings.
 */

import type { StoredRules } from './planRules'

let active: StoredRules | undefined

export function setActiveRules(rules: StoredRules | undefined): void {
  active = rules
}

export function activeRules(): StoredRules | undefined {
  return active
}
