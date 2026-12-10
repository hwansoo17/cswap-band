import type { Host } from '../../hooks/band/host'

export type Reply = { exitCode: number; stdout: string; stderr?: string }
// What a command answers: a reply, 'missing' when its executable cannot start, or 'timeout' when it is
// still running at its timeout (the clock moves on by the timeout, and the run rejects, as the engine's does).
export type Script = (argv: readonly string[]) => Reply | 'missing' | 'timeout'

// An in-memory Host: env from a record, processes from a script, files in a Map, a clock the test sets.
export function fakeHost(opts: { env?: Record<string, string>; script?: Script; now?: number } = {}) {
  const calls: { argv: readonly string[]; timeoutMs?: number }[] = []
  const files = new Map<string, string>()
  let now = opts.now ?? 0
  const parent = (p: string) => p.slice(0, p.lastIndexOf('/'))
  const host: Host = {
    env: { get: async name => opts.env?.[name] },
    clock: { now: async () => now },
    process: {
      run: async (argv, init) => {
        calls.push({ argv, timeoutMs: init?.timeoutMs })
        const r = opts.script?.(argv) ?? 'missing'
        if (r === 'missing') throw new Error(`${argv[0]}: not found`)
        if (r === 'timeout') {
          now += init?.timeoutMs ?? 30_000
          throw new Error(`${argv[0]}: timed out`)
        }
        return { exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr ?? '' }
      },
    },
    fs: {
      read: async path => {
        const text = files.get(path)
        if (text === undefined) throw new Error(`ENOENT: ${path}`)
        return text
      },
      write: async (path, data) => void files.set(path, data),
      list: async (path = '') => {
        const names = [...files.keys()].filter(p => parent(p) === path).map(p => p.slice(path.length + 1))
        if (names.length === 0) throw new Error(`ENOENT: ${path}`)
        return names.map(name => ({ name, kind: 'file' }))
      },
    },
  }
  return { host, calls, files, setNow: (ms: number) => void (now = ms) }
}
