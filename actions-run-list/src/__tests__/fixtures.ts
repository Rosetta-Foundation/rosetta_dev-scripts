import type { IRun, IRunJob, IRunListConfig } from '../types.js';

export const testConfig = (storePath: string): IRunListConfig => ({
  bindHost: '127.0.0.1',
  port: 8788,
  token: 'test-token',
  storePath,
  instanceId: 'test-instance',
  staleAfterMs: 15 * 60 * 1000,
  etaMinSamples: 3,
  etaSampleSize: 20,
  progressNotesCap: 80,
  statusReasonMaxChars: 200
});

export const job = (
  partial: Partial<IRunJob> & Pick<IRunJob, 'id'>
): IRunJob => ({
  name: partial.name ?? partial.id,
  status: 'queued',
  conclusion: null,
  ...partial
});

export const run = (partial: Partial<IRun> & Pick<IRun, 'runId'>): IRun => ({
  repo: 'example/demo-repo',
  instanceId: 'test-instance',
  sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  kind: 'local-ci',
  source: 'laptop',
  status: 'completed',
  conclusion: 'success',
  startedAt: '2026-11-29T12:00:00.000Z',
  finishedAt: '2026-11-29T12:10:00.000Z',
  durationSeconds: 600,
  jobs: [],
  progressNotes: [],
  groups: ['backend'],
  env: null,
  actor: 'operator',
  updatedAt: '2026-11-29T12:10:00.000Z',
  ...partial
});
