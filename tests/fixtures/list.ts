// The shape of `cswap list --json` (claude-swap 1.5.0), trimmed: two accounts, the second active and limited.
export const LIST = JSON.stringify({
  schemaVersion: 1,
  activeAccountNumber: 2,
  accounts: [
    {
      number: 1, email: 'alice@example.com', active: false, usageStatus: 'ok',
      usage: {
        fiveHour: { pct: 41.0, resetsAt: '2026-12-09T13:30:00+00:00', countdown: '4h 36m' },
        sevenDay: { pct: 21.0, resetsAt: '2026-12-13T08:00:00+00:00' },
        scoped: [{ name: 'Fable', pct: 22.0, resetsAt: '2026-12-13T08:00:00+00:00' }],
      },
      plan: { label: 'Max 5x', tier: 'default_claude_max_5x' }, usageAgeSeconds: 12.0,
    },
    {
      number: 2, email: 'team@example.com', alias: 'work', active: true, usageStatus: 'ok',
      usage: {
        fiveHour: { pct: 20.0, resetsAt: '2026-12-09T15:00:00.304034+00:00' },
        sevenDay: { pct: 50.0, resetsAt: '2026-12-15T03:00:00+00:00', aheadOfPace: true },
      },
      plan: { label: 'Max 5x' }, usageAgeSeconds: 0.0, loginExpiresAt: '2027-01-05T12:45:50Z',
    },
  ],
})
