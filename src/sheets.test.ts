/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// Every bottom sheet wears the handle (components/SheetHandle): it is what a
// sheet is dragged down by, and what makes it answer Android back. A sheet
// written without one stays up while back goes to Today behind it, which is
// how the weigh-in sheet behaved until 2026-12-04.

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`
    if (e.isDirectory()) return sources(p)
    return /\.tsx$/.test(e.name) ? [p] : []
  })
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length

it('gives every bottom sheet a handle', () => {
  const bare = sources('src').flatMap((p) => {
    if (p.startsWith('src/shots/')) return []
    const code = readFileSync(join(process.cwd(), p), 'utf8')
    // A sheet is a dimmed backdrop with its panel at the bottom; a toast or a
    // celebration is drawn over the page without one.
    const sheets = count(code, /fixed inset-0 [^"'`]*\bitems-end\b[^"'`]*bg-black\/60/g)
    const handles = count(code, /<SheetHandle\b/g)
    return sheets === handles ? [] : [`${p}: ${sheets} sheets, ${handles} handles`]
  })
  expect(bare).toEqual([])
})
