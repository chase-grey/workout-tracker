import { describe, expect, it } from 'vitest'
import { guardMove } from './backGuardMove'

describe('guardMove', () => {
  // The grey screen: a guard pushed on a fresh launch sits on an entry nobody
  // has touched, and the browser's back skips straight past it.
  it('never pushes the guard before the page has been touched', () => {
    expect(guardMove({ claims: 1, own: false, touched: false })).toBe('wait')
    expect(guardMove({ claims: 3, own: false, touched: false })).toBe('wait')
  })

  it('pushes it once the page has been touched', () => {
    expect(guardMove({ claims: 1, own: false, touched: true })).toBe('push')
  })

  it('keeps exactly one guard while anything claims back', () => {
    expect(guardMove({ claims: 2, own: true, touched: true })).toBe('none')
  })

  it('drops the guard when nothing claims back, and leaves a bare stack alone', () => {
    expect(guardMove({ claims: 0, own: true, touched: true })).toBe('drop')
    expect(guardMove({ claims: 0, own: false, touched: true })).toBe('none')
    expect(guardMove({ claims: 0, own: false, touched: false })).toBe('none')
  })
})
