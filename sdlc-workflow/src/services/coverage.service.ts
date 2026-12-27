import { inject, injectable } from 'inversify';
import { posix } from 'node:path';
import type { ICoverageRepository } from '../repositories/coverage.repository';
import type { CoverageInput, CoverageResult } from '../types';
import { WORKFLOW_TOKENS as T } from '../tokens';
import {
  coverageContract,
  coverageFile,
  changedLines,
  checkCoverage,
  emptyCounts,
  addCoverage
} from '../utils/coverage';

export interface ICoverageService {
  evaluate(input: CoverageInput): CoverageResult[];
}

/** Evaluate both trees under a single reviewed policy, independent of their toolchains. */
@injectable()
export class CoverageService implements ICoverageService {
  constructor(
    @inject(T.CoverageRepository) private readonly _repo: ICoverageRepository
  ) {}
  evaluate({ repo, baseline, base, head }: CoverageInput): CoverageResult[] {
    const current = this._repo.files(repo, head);
    const previous = this._repo.files(baseline, base);
    if (!current.includes('.sdlc/coverage.json'))
      throw new Error('Missing tracked coverage contract');
    const changes = this._repo.changes(repo, base, head);
    const known = new Set(previous);
    return coverageContract(this._repo.contract(repo)).map(suite => {
      const result: CoverageResult = {
        suite: suite.name,
        baseline: emptyCounts(),
        overall: emptyCounts(),
        critical: emptyCounts(),
        changed: emptyCounts(),
        failures: []
      };
      const critical = new Set(suite.critical);
      for (const isHead of [false, true]) {
        const report = this._repo.report(
          isHead ? repo : baseline,
          suite.report
        );
        for (const path of isHead ? current : previous) {
          const match = (pattern: string) => posix.matchesGlob(path, pattern);
          if (
            !suite.production.some(match) ||
            suite.exclude.some(e => match(e.pattern))
          )
            continue;
          if (!report.has(path))
            throw new Error(
              'Missing coverage for ' + path + ' at ' + (isHead ? head : base)
            );
          const file = coverageFile(report.get(path));
          if (!file.statements.length)
            throw new Error('No statement evidence for ' + path);
          addCoverage(isHead ? result.overall : result.baseline, file);
          if (!isHead) continue;
          const matches = suite.critical.filter(match);
          for (const pattern of matches) critical.delete(pattern);
          if (matches.length) addCoverage(result.critical, file);
          if (!known.has(path)) addCoverage(result.changed, file);
          else if (changes.has(path))
            addCoverage(
              result.changed,
              file,
              changedLines(this._repo.diff(repo, base, head, path))
            );
        }
      }
      if (critical.size)
        throw new Error(
          'Unmatched critical patterns: ' + [...critical].join(', ')
        );
      result.failures = checkCoverage(suite, result);
      return result;
    });
  }
}
