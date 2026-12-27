import { posix } from 'node:path';
import type {
  CoverageCounts,
  CoverageFile,
  CoverageMetric,
  CoveragePoint,
  CoverageResult,
  CoverageSuite
} from '../types';

const metrics: CoverageMetric[] = [
  'statements',
  'functions',
  'branches',
  'lines'
];
type Row = Record<string, unknown>;
function requireValue(value: unknown, reason: string): asserts value {
  if (!value)
    throw new Error('Invalid coverage evidence or contract: ' + reason);
}
function object(value: unknown): Row {
  requireValue(
    value && typeof value === 'object' && !Array.isArray(value),
    'object expected'
  );
  return value as Row;
}
function exact(value: unknown, keys: string[]): Row {
  const row = object(value);
  requireValue(
    Object.keys(row).length === keys.length &&
      keys.every(k => Object.hasOwn(row, k)),
    keys.join(', ')
  );
  return row;
}
function text(value: unknown): string {
  requireValue(
    typeof value === 'string' && value.trim().length > 0,
    'empty string'
  );
  return value;
}
function relativePath(value: unknown): string {
  const path = text(value);
  requireValue(
    !/^(?:\/|[A-Za-z]:|!)|[\\\0]|(?:^|\/)\.{1,2}(?:\/|$)/.test(path) &&
      posix.normalize(path) === path,
    'relative path required'
  );
  return path;
}
function patterns(value: unknown): string[] {
  requireValue(Array.isArray(value) && value.length, 'patterns');
  return value.map(relativePath);
}
function percent(value: unknown): number {
  requireValue(
    typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 100,
    'integer percentage'
  );
  return value;
}
/** Strict v1 shape. No implicit thresholds, scopes or exclusions. */
export function coverageContract(value: unknown): CoverageSuite[] {
  const { version, suites } = exact(value, ['version', 'suites']);
  requireValue(
    version === 1 && Array.isArray(suites) && suites.length,
    'version or suites'
  );
  const names = new Set<string>();
  return suites.map(item => {
    const row = exact(item, [
      'name',
      'report',
      'production',
      'critical',
      'exclude',
      'minimum'
    ]);
    const name = text(row.name);
    requireValue(
      !names.has(name) && Array.isArray(row.exclude),
      'duplicate suite or missing exclusions'
    );
    names.add(name);
    const floor = exact(row.minimum, ['overall', 'critical', 'changed']);
    return {
      name,
      report: relativePath(row.report),
      production: patterns(row.production),
      critical: patterns(row.critical),
      exclude: row.exclude.map(x => {
        const e = exact(x, ['pattern', 'reason']);
        return { pattern: relativePath(e.pattern), reason: text(e.reason) };
      }),
      minimum: {
        overall: percent(floor.overall),
        critical: percent(floor.critical),
        changed: percent(floor.changed)
      }
    };
  });
}
function integer(value: unknown, min: number): number {
  requireValue(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min,
    'invalid line or count'
  );
  return value;
}
function line(loc: unknown): number {
  return integer(object(object(loc).start).line, 1);
}
function pairs(map: unknown, hits: unknown): [Row, unknown][] {
  const locations = object(map);
  const counters = exact(hits, Object.keys(locations));
  return Object.entries(locations).map(([k, v]) => [object(v), counters[k]]);
}
/** Normalize Istanbul locations and counters, including synthetic implicit else arms. */
export function coverageFile(raw: unknown): CoverageFile {
  const row = object(raw);
  if (Object.hasOwn(row, 'statements')) {
    const data = exact(row, ['statements', 'branches', 'functions']);
    function points(key: string): CoveragePoint[] {
      const list = data[key];
      requireValue(Array.isArray(list), key);
      return list.map(entry => {
        const point = exact(
          entry,
          key === 'branches' ? ['line', 'hits', 'decision'] : ['line', 'hits']
        );
        return {
          line: integer(point.line, 1),
          hits: integer(point.hits, 0),
          ...(key === 'branches'
            ? { decision: integer(point.decision, 1) }
            : {})
        };
      });
    }
    return {
      statements: points('statements'),
      functions: points('functions'),
      branches: points('branches')
    };
  }
  const statements = pairs(row.statementMap, row.s).map(([loc, hits]) => ({
    line: line(loc),
    hits: integer(hits, 0)
  }));
  const functions = pairs(row.fnMap, row.f).map(([fn, hits]) => ({
    line: line(fn.decl),
    hits: integer(hits, 0)
  }));
  const branches = pairs(row.branchMap, row.b).flatMap(([branch, hits]) => {
    const decision = line(branch.loc);
    const arms = branch.locations;
    requireValue(
      Array.isArray(arms) &&
        Array.isArray(hits) &&
        arms.length &&
        arms.length === hits.length,
      'branch arms'
    );
    return arms.map((arm, i) => {
      const implicit =
        branch.type === 'if' &&
        i === 1 &&
        Object.keys(object(object(arm).start)).length === 0;
      return {
        decision,
        line: implicit ? decision : line(arm),
        hits: integer(hits[i], 0)
      };
    });
  });
  return { statements, functions, branches };
}

/** Parse zero-context diff headers. Deletion-only hunks contribute no new lines. */
export function changedLines(diff: string): Set<number> {
  const lines = new Set<number>();
  for (const [, start, size = '1'] of diff.matchAll(
    /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm
  )) {
    for (let i = 0; i < Number(size); i++) lines.add(Number(start) + i);
  }
  requireValue(!/^Binary files .* differ$/m.test(diff), 'binary source diff');
  return lines;
}
export function emptyCounts(): CoverageCounts {
  return {
    statements: { covered: 0, total: 0 },
    branches: { covered: 0, total: 0 },
    functions: { covered: 0, total: 0 },
    lines: { covered: 0, total: 0 }
  };
}
/** A line is hit if any statement starting there ran. Count each arm independently. */
export function addCoverage(
  totals: CoverageCounts,
  file: CoverageFile,
  changed?: Set<number>
): void {
  const lines = new Map<number, number>();
  function count(metric: CoverageMetric, point: CoveragePoint) {
    if (
      changed &&
      !changed.has(point.line) &&
      !(point.decision && changed.has(point.decision))
    )
      return;
    totals[metric].total++;
    if (point.hits > 0) totals[metric].covered++;
  }
  for (const point of file.statements) {
    count('statements', point);
    lines.set(point.line, Math.max(lines.get(point.line) ?? 0, point.hits));
  }
  for (const [line, hits] of lines) count('lines', { line, hits });
  for (const point of file.functions) count('functions', point);
  for (const point of file.branches) count('branches', point);
}
/** Compare exact ratios. A genuinely empty changed metric is inapplicable. */
export function checkCoverage(
  suite: CoverageSuite,
  result: CoverageResult
): string[] {
  const failures: string[] = [];
  for (const metric of metrics) {
    const prior = result.baseline[metric],
      now = result.overall[metric];
    if (!prior.total) failures.push('baseline ' + metric + ' missing');
    else if (
      BigInt(now.covered) * BigInt(prior.total) <
      BigInt(prior.covered) * BigInt(now.total)
    )
      failures.push(metric + ' regressed');
    for (const scope of ['overall', 'critical', 'changed'] as const) {
      const { total, covered } = result[scope][metric];
      if (!total && scope !== 'changed')
        failures.push(scope + ' ' + metric + ' missing');
      else if (
        BigInt(covered) * 100n <
        BigInt(total) * BigInt(suite.minimum[scope])
      )
        failures.push(
          scope + ' ' + metric + ' below ' + suite.minimum[scope] + '%'
        );
    }
  }
  return failures;
}
