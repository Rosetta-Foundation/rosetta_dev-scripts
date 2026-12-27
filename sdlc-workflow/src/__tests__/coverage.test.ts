import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  symlinkSync,
  realpathSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CoverageHandler } from '../handlers/coverage.handler';
import { CoverageRepository } from '../repositories/coverage.repository';
import { CoverageService } from '../services/coverage.service';
import type { CoverageInput, CoverageSuite } from '../types';
import {
  addCoverage,
  changedLines,
  coverageContract,
  coverageFile,
  emptyCounts,
  checkCoverage
} from '../utils/coverage';

const suite: CoverageSuite = {
  name: 'synthetic',
  production: ['src/**/*.ts'],
  critical: ['src/a.ts'],
  report: 'hits.json',
  exclude: [{ pattern: 'src/test.ts', reason: 'test fixture' }],
  minimum: { overall: 85, changed: 90, critical: 95 }
};
const contract = { version: 1, suites: [suite] };
const loc = (line: number) => ({ start: { line } });
const file = {
  statementMap: { 0: loc(1), 1: loc(2), 2: loc(2) },
  s: { 0: 1, 1: 1, 2: 1 },
  fnMap: { 0: { decl: loc(1) } },
  f: { 0: 1 },
  branchMap: {
    0: { type: 'if', loc: loc(1), locations: [loc(2), { start: {} }] }
  },
  b: { 0: [1, 1] }
};
describe('coverage accounting', () => {
  test('requires reviewed settings and reasons and rejects unknown keys', () => {
    expect(coverageContract(contract)).toEqual([suite]);
    for (const data of [
      null,
      [],
      {},
      { ...contract, version: 2 },
      { ...contract, suites: [suite, suite] },
      ...[
        { minimum: { ...suite.minimum, changed: 100.1 } },
        { report: '../tmp' },
        { critical: [] },
        { exclude: [{ pattern: 'x', reason: ' ' }] },
        { typo: true }
      ].map(edit => ({ version: 1, suites: [{ ...suite, ...edit }] }))
    ]) {
      expect(() => coverageContract(data)).toThrow();
    }
  });
  test('deduplicates lines, counts a partial branch and includes implicit else at the decision', () => {
    const normalized = coverageFile({
      ...file,
      b: { 0: [1, 0] },
      s: { 0: 1, 1: 1, 2: 0 }
    });
    expect(coverageFile(normalized)).toEqual(normalized);
    const summary = emptyCounts();
    addCoverage(summary, normalized);
    expect(summary).toEqual({
      branches: { covered: 1, total: 2 },
      functions: { covered: 1, total: 1 },
      statements: { covered: 2, total: 3 },
      lines: { covered: 2, total: 2 }
    });
    const decision = emptyCounts();
    addCoverage(decision, normalized, new Set([1]));
    expect(decision.branches).toEqual(summary.branches);
    const arm = emptyCounts();
    addCoverage(arm, normalized, new Set([2]));
    expect(arm.branches).toEqual({ covered: 1, total: 1 });
    expect(arm.functions.total).toBe(0);
  });
  test('requires complete and valid evidence', () => {
    for (const edit of [
      { s: {} },
      { s: { 0: 1, 1: 2, 3: 1 } },
      { f: { 0: -1 } },
      { b: { 0: [1] } },
      { b: { 0: [NaN, 2] } },
      { b: null },
      { fnMap: {} },
      { statements: [] }
    ]) {
      expect(() => coverageFile({ ...file, ...edit })).toThrow();
    }
    expect(() =>
      coverageFile({ statements: 1, functions: [], branches: [] })
    ).toThrow();
    expect(() =>
      coverageFile({
        statements: [],
        functions: [],
        branches: [{ line: 1, hits: 1 }]
      })
    ).toThrow();
  });
  test('counts exact ratios even if displayed percentages round up', () => {
    const result = {
      suite: 'case',
      baseline: emptyCounts(),
      overall: emptyCounts(),
      changed: emptyCounts(),
      critical: emptyCounts(),
      failures: []
    };
    expect(checkCoverage(suite, result)).toHaveLength(12);
    for (const totals of [result.baseline, result.overall, result.critical])
      addCoverage(totals, coverageFile(file));
    expect(checkCoverage(suite, result)).toEqual([]);
    result.overall.functions = { covered: 99999, total: 100000 };
    result.changed.lines = { covered: 89999, total: 100000 };
    result.critical.branches = { covered: 94999, total: 100000 };
    expect(checkCoverage(suite, result)).toEqual([
      'functions regressed',
      'critical branches below 95%',
      'changed lines below 90%'
    ]);
  });
  test('counts additions only and rejects binary evidence', () => {
    expect([
      ...changedLines('@@ -1 +2 @@\n@@ -2 +4,0 @@\n@@ -4 +7,2 @@ x')
    ]).toEqual([2, 7, 8]);
    expect(() => changedLines('Binary files a/a and b/a differ')).toThrow();
  });
});

describe('coverage command with two clean Git revisions', () => {
  const access = new CoverageRepository();
  const service = new CoverageService(access);
  let root: string, repo: string, baseline: string, input: CoverageInput;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Unit',
        '-c',
        'user.email=unit@example.invalid',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args
      ],
      { cwd, encoding: 'utf8' }
    ).trim();
  const write = (file: string, data: unknown) =>
    writeFileSync(file, JSON.stringify(data));
  const commit = () => {
    git(repo, 'add', '--', '.sdlc', 'src');
    git(repo, 'commit', '-qm', 'fixture');
    return git(repo, 'rev-parse', 'HEAD');
  };
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'coverage gate ')));
    repo = join(root, 'head');
    baseline = join(root, 'base');
    mkdirSync(repo);
    git(repo, 'init', '-q');
    for (const folder of ['.sdlc', 'src']) mkdirSync(join(repo, folder));
    write(join(repo, '.sdlc/coverage.json'), contract);
    for (const name of ['a', 'old', 'test'])
      writeFileSync(join(repo, 'src', name + '.ts'), 'one\ntwo\n');
    const base = commit();
    git(repo, 'worktree', 'add', '--quiet', '--detach', baseline, base);
    git(repo, 'mv', 'src/old.ts', 'src/new file.ts');
    writeFileSync(join(repo, 'src/a.ts'), 'one\nchanged\n');
    const head = commit();
    input = { repo, baseline, base, head };
    write(join(baseline, 'hits.json'), {
      'src/a.ts': file,
      'src/old.ts': file
    });
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const report = () => ({
    [join(repo, 'src/a.ts')]: file,
    'src/new file.ts': file
  });
  const path = () => join(repo, 'hits.json');
  beforeEach(() => write(path(), report()));
  test('counts the entire rename and just the changed arm of existing source', () => {
    const [result] = service.evaluate(input);
    expect(result.failures).toEqual([]);
    expect(result.changed.branches.total).toBe(3);
    expect(result.changed.statements.total).toBe(5);
    expect(result.critical.functions.total).toBe(1);
    expect(result.overall.lines.total).toBe(4);
  });
  test('empty diffs have no changed denominator', () => {
    const [result] = service.evaluate({
      ...input,
      baseline: repo,
      base: input.head
    });
    expect(result.changed).toEqual(emptyCounts());
    expect(result.failures).toEqual([]);
  });
  test('identifies omissions at the base revision', () => {
    const path = join(baseline, 'hits.json');
    write(path, { 'src/a.ts': file });
    try {
      expect(() => service.evaluate(input)).toThrow(
        'Missing coverage for src/old.ts at ' + input.base
      );
    } finally {
      write(path, { 'src/a.ts': file, 'src/old.ts': file });
    }
  });
  test('fails on unreported modules, malformed reports, unsafe paths or wrong revisions', () => {
    expect(() => service.evaluate({ ...input, head: input.base })).toThrow(
      'revision'
    );
    expect(() => access.files(repo, 'HEAD')).toThrow('revision');
    expect(() => access.changes(repo, input.head, input.base)).toThrow(
      'ancestor'
    );
    write(path(), { 'src/a.ts': file });
    expect(() => service.evaluate(input)).toThrow('Missing coverage');
    for (const data of [
      [],
      { '../unknown': file },
      { ...report(), 'src/a.ts': file },
      {
        ...report(),
        'src/new file.ts': { statements: [], functions: [], branches: [] }
      }
    ]) {
      write(path(), data);
      expect(() => service.evaluate(input)).toThrow();
    }
    rmSync(path());
    expect(() => service.evaluate(input)).toThrow();
    symlinkSync(join(baseline, 'hits.json'), path());
    expect(() => service.evaluate(input)).toThrow('outside');
    rmSync(path());
  });
  test('an untested new file blocks the command and prints the failing counts', () => {
    const print = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const handler = new CoverageHandler(service);
      expect(handler.run(input)).toBe(0);
      write(path(), {
        ...report(),
        'src/new file.ts': {
          ...file,
          s: { 0: 0, 1: 0, 2: 0 },
          f: { 0: 0 },
          b: { 0: [0, 0] }
        }
      });
      expect(handler.run(input)).toBe(1);
      expect(print.mock.calls[1][0]).toContain('branches regressed');
    } finally {
      print.mockRestore();
    }
  });
  test('rejects dirty checkouts, unmatched critical paths and untracked policy', () => {
    write(join(repo, '.sdlc/coverage.json'), {
      version: 1,
      suites: [{ ...suite, critical: ['missing.ts'] }]
    });
    expect(() => service.evaluate(input)).toThrow('changed during measurement');
    expect(() => service.evaluate({ ...input, head: commit() })).toThrow(
      'Unmatched critical'
    );
    git(repo, 'rm', '-q', '.sdlc/coverage.json');
    git(repo, 'commit', '-qm', 'remove policy');
    expect(() =>
      service.evaluate({ ...input, head: git(repo, 'rev-parse', 'HEAD') })
    ).toThrow('Missing tracked');
    git(repo, 'reset', '--hard', input.head);
  });
});
