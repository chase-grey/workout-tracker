/**
 * The plan rules as the coach reads and changes them (see lib/planRules).
 *
 * Everything here is built from {@link RULE_SPECS}, the same table Settings
 * draws its controls from, so a rule a person can set is one the coach can
 * propose and is told about, and the other way round.
 *
 * Pure module — no React/DOM.
 */

import {
  RULE_SPECS,
  ruleValueLabel,
  rulesOf,
  shownRules,
  withRule,
  type PlanRules,
  type RuleContext,
  type RuleKey,
  type RuleSpec,
  type StoredRules,
} from './planRules'

/** What `update_rules` is called with: any of the rules, each set to one of its options. */
export type RulesEdit = Partial<Record<RuleKey, string | number>>

/** The JSON schema of the tool's `rules` argument: every rule, with its options. */
export function rulesToolProperties(): Record<string, { enum: (string | number)[]; description: string }> {
  return Object.fromEntries(
    RULE_SPECS.map((spec) => [spec.key, { enum: spec.options.map((o) => o.value), description: spec.about }]),
  )
}

/** The option of `spec` that `value` names, however the model typed it ("5" for 5). */
function optionOf(spec: RuleSpec, value: unknown): string | number | undefined {
  return spec.options.find((o) => o.value === value || String(o.value) === String(value))?.value
}

/**
 * Apply a proposed change of rules. Nothing is mutated: the rules to store come
 * back, with one line per change as the approve card shows it. A rule that is
 * unknown, set to something it has no option for, or has nothing in this
 * person's plan to act on is reported and skipped.
 */
export function applyRuleEdits(
  stored: StoredRules | null | undefined,
  edit: RulesEdit | null | undefined,
  ctx: RuleContext,
): { rules: StoredRules; applied: string[]; errors: string[] } {
  let next: StoredRules = stored ?? {}
  const applied: string[] = []
  const errors: string[] = []
  for (const [key, raw] of Object.entries(edit ?? {})) {
    const spec = RULE_SPECS.find((s) => s.key === key)
    if (!spec) {
      errors.push(`no rule "${key}"`)
      continue
    }
    const value = optionOf(spec, raw)
    if (value === undefined) {
      errors.push(`"${key}" takes one of ${spec.options.map((o) => o.value).join(', ')}`)
      continue
    }
    next = withRule(next, spec.key, value as PlanRules[RuleKey], ctx.today)
    // Judged with the change in place: a rule that only applies once another
    // is on (what the abs' time goes to) can be set in the same call.
    if (!spec.applies(ctx, rulesOf(next, ctx))) {
      errors.push(`nothing in this plan for "${key}" to act on`)
      continue
    }
    applied.push(`${spec.label(ctx)}: ${ruleValueLabel(spec, value)}`)
  }
  return { rules: applied.length ? next : (stored ?? {}), applied, errors }
}

/**
 * The rules in force, one line each, for the coach's context: only the ones
 * this person's plan gives something to act on.
 */
export function renderRules(stored: StoredRules | null | undefined, ctx: RuleContext): string[] {
  const rules = rulesOf(stored, ctx)
  return shownRules(ctx, rules).map((spec) => {
    const options = spec.options.map((o) => o.value).join(' | ')
    return `- ${spec.key} = ${rules[spec.key]} (${options}): ${spec.about}`
  })
}
