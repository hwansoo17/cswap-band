// The part of a plugin's `$` the cswap, ledger and auto modules use. A plugin's EngineInterface fits it as is;
// tests hand in an in-memory one (the test kit's own `$` has none of these nouns).
export type Host = {
  env: { get: (name: string) => Promise<string | undefined> }
  clock: { now: () => Promise<number> }
  process: {
    run: (argv: readonly string[], init?: { timeoutMs?: number }) => Promise<{ exitCode: number; stdout: string; stderr: string }>
  }
  fs: {
    read: (path: string) => Promise<string>
    write: (path: string, data: string) => Promise<void>
    list: (path?: string) => Promise<readonly { name: string; kind: string }[]>
  }
}
