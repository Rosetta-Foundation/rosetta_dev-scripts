import { inject, injectable } from 'inversify';
import { WORKFLOW_TOKENS as T } from '../tokens';
import type { ICoverageService } from '../services/coverage.service';
import type { CoverageInput } from '../types';

export interface ICoverageHandler {
  run(input: CoverageInput): number;
}
/** Emit machine-readable counts even when a policy floor blocks the PR. */
@injectable()
export class CoverageHandler implements ICoverageHandler {
  constructor(
    @inject(T.CoverageService) private readonly _service: ICoverageService
  ) {}
  run(input: CoverageInput): number {
    const results = this._service.evaluate(input);
    console.log(
      JSON.stringify({ base: input.base, head: input.head, results }, null, 2)
    );
    return results.some(result => result.failures.length > 0) ? 1 : 0;
  }
}
