import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { CHUNK_GONE, chunkLoader } from './lazyChunks'

describe('chunkLoader', () => {
  it('loads once, however many ask', async () => {
    let calls = 0
    const load = chunkLoader(async () => ++calls)
    expect(await Promise.all([load(), load()])).toEqual([1, 1])
    expect(await load()).toBe(1)
  })

  it('says the page is a build behind when the file is gone, and asks again next time', async () => {
    let gone = true
    const load = chunkLoader(async () => {
      if (gone) throw new TypeError('error loading dynamically imported module')
      return 'sdk'
    })
    await expect(load()).rejects.toThrow(CHUNK_GONE)
    gone = false
    expect(await load()).toBe('sdk')
  })
})

/** Every source file under src that ships: no tests, no shots harness. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name)
    if (statSync(file).isDirectory()) return name === 'shots' ? [] : sources(file)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [file] : []
  })
}

describe('a package loaded on first use', () => {
  // A chunk loaded anywhere else is not warmed, and a page a build behind
  // cannot fetch it once the build that made it is gone. An address built at
  // run time (the QR libraries, off a CDN) is not a file of ours and is exempt.
  it('is loaded through lazyChunks, nowhere else', () => {
    const src = path.resolve(__dirname, '..')
    const strays = sources(src)
      .filter((file) => path.basename(file) !== 'lazyChunks.ts')
      // `import('x').Name` after a colon, bracket or comma is a type, and loads nothing.
      .filter((file) => /(?<![:<,|&]\s*)\bimport\(\s*['"`]/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(src, file))
    expect(strays).toEqual([])
    // Every source file is read; on a busy machine that has outrun the default five seconds.
  }, 30_000)
})
