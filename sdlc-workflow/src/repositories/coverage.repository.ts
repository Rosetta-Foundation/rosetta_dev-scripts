import { injectable } from 'inversify';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { relative, resolve, sep, isAbsolute } from 'node:path';

export interface ICoverageRepository {
  files(root: string, sha: string): string[];
  contract(root: string): unknown;
  report(root: string, path: string): Map<string, unknown>;
  changes(root: string, base: string, head: string): Set<string>;
  diff(root: string, base: string, head: string, file: string): string;
}
function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
}
function read(root: string, file: string): unknown {
  const path = realpathSync(resolve(root, file));
  if (!path.startsWith(realpathSync(root) + sep))
    throw new Error('Evidence outside checkout');
  return JSON.parse(readFileSync(path, 'utf8'));
}
/** Read tracked inventories independently of the test runner's loaded files. */
@injectable()
export class CoverageRepository implements ICoverageRepository {
  files(root: string, sha: string): string[] {
    if (
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha) ||
      git(root, 'rev-parse', 'HEAD').trim() !== sha ||
      git(root, 'rev-parse', '--show-prefix').trim()
    )
      throw new Error('Expected exact coverage revision at repository root');
    if (git(root, 'diff', '--name-only', '-z', sha, '--'))
      throw new Error('Tracked files changed during measurement');
    return git(root, 'ls-tree', '-rz', '--name-only', sha)
      .split('\0')
      .filter(Boolean);
  }
  contract(root: string): unknown {
    return read(root, '.sdlc/coverage.json');
  }
  report(root: string, file: string): Map<string, unknown> {
    const data = read(root, file);
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new Error('Expected file coverage map');
    const result = new Map<string, unknown>();
    for (const [name, value] of Object.entries(data)) {
      const path = relative(root, resolve(root, name)).split(sep).join('/');
      if (isAbsolute(path) || path.startsWith('../') || result.has(path))
        throw new Error('Ambiguous coverage path: ' + name);
      result.set(path, value);
    }
    return result;
  }
  changes(root: string, base: string, head: string): Set<string> {
    if (git(root, 'merge-base', base, head).trim() !== base)
      throw new Error('Coverage base is not an ancestor');
    return new Set(
      git(root, 'diff', '--no-renames', '--name-only', '-z', base, head, '--')
        .split('\0')
        .filter(Boolean)
    );
  }
  diff(root: string, base: string, head: string, file: string): string {
    return git(
      root,
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--no-color',
      '-U0',
      base,
      head,
      '--',
      file
    );
  }
}
