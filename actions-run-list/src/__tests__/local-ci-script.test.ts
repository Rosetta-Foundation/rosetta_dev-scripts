import { execFile } from 'node:child_process';
import {
  existsSync,
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const repoRoot = join(__dirname, '../../..');
const localCi = join(repoRoot, 'scripts/local-ci.sh');
const recordRun = join(repoRoot, 'actions-run-list/scripts/record-run.sh');

type RunResult = { code: number; stdout: string; stderr: string };

const run = async (
  file: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<RunResult> => {
  try {
    const result = await exec(file, args, {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      timeout: 30_000
    });
    return {
      code: 0,
      stdout: result.stdout,
      stderr: result.stderr ?? ''
    };
  } catch (err) {
    const error = err as {
      code?: number | string;
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    const code =
      typeof error.status === 'number'
        ? error.status
        : typeof error.code === 'number'
          ? error.code
          : 1;
    return {
      code,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? ''
    };
  }
};

describe('local CI telemetry', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const recorder = (exitCode: number): { script: string; log: string } => {
    const dir = mkdtempSync(join(tmpdir(), 'local-ci-'));
    dirs.push(dir);
    const script = join(dir, 'record.sh');
    const log = join(dir, 'log');
    writeFileSync(
      script,
      `#!/usr/bin/env bash\nprintf '%s\\n' "$1" >> "$LOCAL_CI_RECORD_LOG"\nexit ${exitCode}\n`
    );
    chmodSync(script, 0o755);
    return { script, log };
  };

  it('passes the worker limit to all three suites', async () => {
    const rec = recorder(0);
    const dir = join(rec.script, '..');
    const stub = join(dir, 'bun');
    writeFileSync(stub, '#!/bin/bash\necho "$*" >> "$BUN_LOG"\n');
    chmodSync(stub, 0o700);
    const result = await run('bash', [localCi], {
      PATH: dir + ':' + process.env.PATH,
      BUN_LOG: rec.log,
      LOCAL_CI_WORKERS: '3',
      LOCAL_CI_CHECK_COMMAND: '',
      ACTIONS_RUN_LIST_TELEMETRY: '0'
    });
    expect(result.code).toBe(0);
    const tests = readFileSync(rec.log, 'utf8')
      .split('\n')
      .filter(line => line.includes('test:coverage'));
    expect(tests).toEqual(Array(3).fill('run test:coverage --maxWorkers=3'));
  }, 30000);

  it('keeps a passing check green when the recorder fails', async () => {
    const rec = recorder(1);
    const result = await run('bash', [localCi], {
      LOCAL_CI_CHECK_COMMAND: 'exit 0',
      LOCAL_CI_RECORD_SH: rec.script,
      LOCAL_CI_RECORD_LOG: rec.log,
      ACTIONS_RUN_LIST_TELEMETRY: '1'
    });
    expect(result.code).toBe(0);
    const payloads = readFileSync(rec.log, 'utf8')
      .split('\n')
      .filter(line => line.length > 0)
      .map(line => JSON.parse(line) as { kind: string; status: string });
    expect(payloads.some(row => row.kind === 'local-ci')).toBe(true);
    expect(payloads.at(-1)?.status).toBe('completed');
  });

  it('preserves a failing check exit code when the recorder fails', async () => {
    const rec = recorder(1);
    const result = await run('bash', [localCi], {
      LOCAL_CI_CHECK_COMMAND: 'exit 3',
      LOCAL_CI_RECORD_SH: rec.script,
      LOCAL_CI_RECORD_LOG: rec.log,
      ACTIONS_RUN_LIST_TELEMETRY: '1'
    });
    expect(result.code).toBe(3);
    const payloads = readFileSync(rec.log, 'utf8')
      .split('\n')
      .filter(line => line.length > 0)
      .map(
        line =>
          JSON.parse(line) as {
            status: string;
            conclusion: string | null;
            failedStep?: string;
          }
      );
    expect(payloads.at(-1)).toMatchObject({
      status: 'completed',
      conclusion: 'failure',
      failedStep: 'check'
    });
  });

  it('skips telemetry without changing a green exit', async () => {
    const rec = recorder(1);
    const result = await run('bash', [localCi], {
      LOCAL_CI_CHECK_COMMAND: 'exit 0',
      LOCAL_CI_RECORD_SH: rec.script,
      LOCAL_CI_RECORD_LOG: rec.log,
      ACTIONS_RUN_LIST_TELEMETRY: '0'
    });
    expect(result.code).toBe(0);
    expect(() => readFileSync(rec.log, 'utf8')).toThrow();
  });
});

describe('record-run.sh', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('records directly without credentials when no URL is configured', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'record-run-'));
    dirs.push(dir);
    const result = await run('bash', [recordRun, '{"runId":"r1"}'], {
      ACTIONS_RUN_LIST_URL: '',
      ACTIONS_RUN_LIST_TOKEN: '',
      ACTIONS_RUN_LIST_TOKEN_FILE: '',
      ACTIONS_RUNS_DIR: dir
    });
    expect(result.code).toBe(0);
    expect(result.stderr).not.toContain('skip');
    expect(existsSync(join(dir, 'runs.sqlite'))).toBe(true);
    expect(existsSync(join(dir, 'token'))).toBe(false);
    expect(result.stderr).not.toContain('no loopback URL');
  });

  it('skips when the token file is missing and exits 0', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'record-run-'));
    dirs.push(dir);
    const result = await run('bash', [recordRun, '{"runId":"r1"}'], {
      ACTIONS_RUN_LIST_URL: 'http://127.0.0.1:9/runs',
      ACTIONS_RUN_LIST_TOKEN: '',
      ACTIONS_RUN_LIST_TOKEN_FILE: join(dir, 'missing-token')
    });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('skip');
    expect(result.stderr).not.toContain('http://127.0.0.1:9');
  });

  it('skips a down server without printing the token', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'record-run-'));
    dirs.push(dir);
    const tokenFile = join(dir, 'token');
    writeFileSync(tokenFile, 'test-token\n', { mode: 0o600 });
    const result = await run('bash', [recordRun, '{"runId":"r1"}'], {
      ACTIONS_RUN_LIST_URL: 'http://127.0.0.1:9/runs',
      ACTIONS_RUN_LIST_TOKEN: '',
      ACTIONS_RUN_LIST_TOKEN_FILE: tokenFile
    });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('server down');
    expect(result.stderr).not.toContain('test-token');
    expect(`${result.stdout}${result.stderr}`).not.toContain('test-token');
  });
});

it('refuses an invalid worker bound before running commands', async () => {
  const result = await run('bash', [localCi], {
    LOCAL_CI_WORKERS: '0',
    LOCAL_CI_CHECK_COMMAND: 'exit 44',
    ACTIONS_RUN_LIST_TELEMETRY: '0'
  });
  expect(result.code).toBe(2);
  expect(result.stderr).toContain('LOCAL_CI_WORKERS');
});
