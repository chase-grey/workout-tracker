/**
 * The packages the app loads on first use rather than at startup, and the one
 * place they are loaded from.
 *
 * A page can be a build behind for a long while: the new worker takes over the
 * moment it installs, and the page waits for a quiet moment to reload (see
 * lib/version). Taking over, the worker throws out the old build's files, and
 * GitHub Pages has already replaced them, so a chunk the old page has not
 * loaded yet is nowhere to be found. On 2026-12-03 that was the coach's SDK:
 * a message typed while a build went out held the reload, and sending it
 * answered "error loading dynamically imported module".
 *
 * So every chunk is loaded into the page soon after it starts, and again the
 * moment a new worker begins installing (see {@link warmChunks}). A module the
 * page already holds is never fetched again, whatever happens to its file. The
 * files are in the worker's precache either way, so this costs no download.
 *
 * A new package loaded with `import()` goes in {@link CHUNKS} and is reached
 * through {@link loadChunk}; `lazyChunks.test.ts` fails on one imported
 * anywhere else.
 */
const CHUNKS = {
  anthropic: () => import('@anthropic-ai/sdk'),
  vision: () => import('@mediapipe/tasks-vision'),
}

export type ChunkName = keyof typeof CHUNKS
type ChunkOf<K extends ChunkName> = Awaited<ReturnType<(typeof CHUNKS)[K]>>

/** What is said when a chunk cannot be had: the page is a build behind and its file is gone. */
export const CHUNK_GONE = 'this needs the new build. restart from settings'

/** One load per chunk, kept only while it is under way or done: a failure is asked again. */
export function chunkLoader<T>(importer: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null
  return () => {
    loading ??= importer().catch((cause: unknown) => {
      loading = null
      throw new Error(CHUNK_GONE, { cause })
    })
    return loading
  }
}

const loaders = Object.fromEntries(
  Object.entries(CHUNKS).map(([name, importer]) => [name, chunkLoader<unknown>(importer)]),
) as Record<ChunkName, () => Promise<unknown>>

export function loadChunk<K extends ChunkName>(name: K): Promise<ChunkOf<K>> {
  return loaders[name]() as Promise<ChunkOf<K>>
}

/** Load every chunk into the page now. A failure here is silent; the real ask reports it. */
export function warmChunks(): void {
  for (const name of Object.keys(loaders) as ChunkName[]) loaders[name]().catch(() => {})
}

/**
 * Warm the chunks once the page has started, and at once when a new worker
 * starts installing, which is the last moment the old files are sure to be
 * there. Call at startup.
 */
export function keepChunksInHand(): void {
  const idle = window.requestIdleCallback
  if (idle) idle(() => warmChunks(), { timeout: 3000 })
  else setTimeout(warmChunks, 1500)
  if (!('serviceWorker' in navigator)) return
  void navigator.serviceWorker.ready
    .then((reg) => reg.addEventListener('updatefound', () => warmChunks()))
    .catch(() => {})
}
