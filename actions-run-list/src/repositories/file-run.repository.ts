import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { inject, injectable } from 'inversify';
import { ACTIONS_RUN_LIST_TOKENS } from '../tokens.js';
import type { IRun, IRunListConfig } from '../types.js';
import { InstanceBoundaryError } from '../utils/instance-boundary.js';

export interface IRunRepository {
  list(): Promise<IRun[]>;
  get(runId: string): Promise<IRun | undefined>;
  upsert(run: IRun): Promise<IRun>;
}

/**
 * Durable JSONL index for one workspace instance (not a gitignored
 * temp directory). Reads hide other instances. Compact keeps their
 * rows so a mis-pointed directory cannot delete them, and a write that
 * would replace another instance's runId is refused.
 */
@injectable()
export class FileRunRepository implements IRunRepository {
  constructor(
    @inject(ACTIONS_RUN_LIST_TOKENS.Config)
    private readonly _config: IRunListConfig
  ) {}

  async list(): Promise<IRun[]> {
    const map = await this._load();
    return [...map.values()].filter(run => this._owned(run));
  }

  async get(runId: string): Promise<IRun | undefined> {
    const map = await this._load();
    const run = map.get(runId);
    if (run === undefined || this._owned(run) === false) {
      return undefined;
    }
    return run;
  }

  async upsert(run: IRun): Promise<IRun> {
    const map = await this._load();
    const existing = map.get(run.runId);
    if (
      run.instanceId !== this._config.instanceId ||
      (existing !== undefined && this._owned(existing) === false)
    ) {
      throw new InstanceBoundaryError();
    }
    map.set(run.runId, run);
    await this._compact(map);
    return run;
  }

  private _owned(run: IRun): boolean {
    return run.instanceId === this._config.instanceId;
  }

  private async _load(): Promise<Map<string, IRun>> {
    const map = new Map<string, IRun>();
    let raw: string;
    try {
      raw = await readFile(this._config.storePath, 'utf8');
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return map;
      }
      throw err;
    }
    for (const line of raw.split('\n')) {
      if (line.trim().length === 0) {
        continue;
      }
      const run = JSON.parse(line) as IRun;
      map.set(run.runId, run);
    }
    return map;
  }

  private async _compact(map: Map<string, IRun>): Promise<void> {
    await mkdir(dirname(this._config.storePath), { recursive: true });
    const body = [...map.values()].map(r => JSON.stringify(r)).join('\n');
    const tmp = `${this._config.storePath}.tmp`;
    await writeFile(tmp, body.length === 0 ? '' : `${body}\n`, 'utf8');
    await rename(tmp, this._config.storePath);
  }
}
