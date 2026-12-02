import { describe, expect, it } from 'vitest'
import { BODY_PREVIEW_CHARS, reportCardLabels, reportCardLines, reportCardTitle } from './reportProposal'

describe('reportProposal', () => {
  it('names what approving does, by who is asking', () => {
    expect(reportCardTitle(true)).toContain('file an issue')
    expect(reportCardTitle(false)).toContain('send feedback')
    expect(reportCardLabels(true).approveLabel).toBe('file it')
    expect(reportCardLabels(false).approveLabel).toBe('send it')
  })

  it('shows the title, the body and the area', () => {
    expect(
      reportCardLines({ title: ' Chat cards ', body: 'Confirm before filing.', area: 'chat' }),
    ).toEqual(['Chat cards', 'Confirm before filing.', 'about: chat'])
  })

  it('leaves out an empty body and the catch-all area', () => {
    expect(reportCardLines({ title: 'x', body: '  ', area: 'other' })).toEqual(['x'])
  })

  it('cuts a long body short on the card', () => {
    const lines = reportCardLines({ title: 'x', body: 'a'.repeat(BODY_PREVIEW_CHARS + 50) })
    expect(lines[1].length).toBe(BODY_PREVIEW_CHARS + 1)
    expect(lines[1].endsWith('…')).toBe(true)
  })
})
