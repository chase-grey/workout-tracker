import { useData } from '../../store/DataContext'
import { toISODate } from '../../lib/dates'
import { rulesOf, shownRules, withRule, type PlanRules, type RuleContext, type RuleKey } from '../../lib/planRules'
import { Choice } from './PlanSetupSection'
import { SETTINGS_LABEL } from './PressButton'

/**
 * The rules for which workout is up and what a session holds, one control
 * each (see lib/planRules). Drawn from the rules table, so a rule added there
 * is here, and only the ones this person's plan gives something to act on are
 * shown. A change is saved as it is made and takes effect at the next session
 * started.
 */
export function RulesSection() {
  const { settings, updateSettings, plan } = useData()
  const ctx: RuleContext = { plan, profile: settings.profile, today: toISODate(new Date()) }
  const rules = rulesOf(settings.planRules, ctx)
  const specs = shownRules(ctx, rules)
  if (specs.length === 0) return null

  const set = (key: RuleKey, value: string | number) =>
    void updateSettings({
      ...settings,
      planRules: withRule(settings.planRules, key, value as PlanRules[RuleKey], ctx.today),
    })

  return (
    <section className="flex flex-col gap-2">
      {specs.map((spec) => {
        const label = spec.label(ctx)
        return (
          <div key={spec.key} className="flex flex-col gap-2">
            <label className={SETTINGS_LABEL}>{label}</label>
            <Choice
              label={label}
              value={rules[spec.key]}
              options={spec.options}
              onChange={(value) => set(spec.key, value)}
            />
          </div>
        )
      })}
    </section>
  )
}
