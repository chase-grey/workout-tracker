/**
 * A report the coach wants to file, as its confirmation card shows it.
 *
 * Chase, issue #55: a report is held behind a card the way a plan edit is, and
 * only goes out once it is approved, as my-brain does with what its chat
 * submits. The card is the whole of what the user sees before saying yes, so it
 * carries the title, what the body says and where in the app it is about.
 */

export type ReportDraft = {
  title: string
  body?: string
  area?: string
}

/** Longest stretch of the body the card shows; the whole body is still what gets filed. */
export const BODY_PREVIEW_CHARS = 600

/** The card's heading: what is about to happen if it is approved. */
export function reportCardTitle(owner: boolean): string {
  return owner ? 'the coach wants to file an issue' : 'the coach wants to send feedback'
}

/** The card's lines: the title, then the body (cut short if long), then the area. */
export function reportCardLines(report: ReportDraft): string[] {
  const lines = [report.title.trim() || '(no title)']
  const body = (report.body ?? '').trim()
  if (body) {
    lines.push(body.length > BODY_PREVIEW_CHARS ? `${body.slice(0, BODY_PREVIEW_CHARS).trimEnd()}…` : body)
  }
  if (report.area && report.area !== 'other') lines.push(`about: ${report.area}`)
  return lines
}

/** The labels on the card's two buttons and on its settled line, as ProposalCard takes them. */
export function reportCardLabels(owner: boolean): {
  approveLabel: string
  rejectLabel: string
  approvedLabel: string
  rejectedLabel: string
} {
  return owner
    ? { approveLabel: 'file it', rejectLabel: "don't file", approvedLabel: 'filed', rejectedLabel: 'not filed' }
    : { approveLabel: 'send it', rejectLabel: "don't send", approvedLabel: 'sent', rejectedLabel: 'not sent' }
}
