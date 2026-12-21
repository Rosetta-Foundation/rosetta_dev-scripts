import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  formatOrigin,
  instanceIdFromWorkspace,
  loadConfig,
  resolveClientTarget,
  resolveLayout,
  resolveWorkspaceRoot,
  shellSingleQuote
} from '../utils/instance-boundary.js';

describe('instance boundary', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const make = (name: string): string => {
    const dir = mkdtempSync(join(tmpdir(), name));
    dirs.push(dir);
    return dir;
  };

  const workspace = (
    tree: string,
    folder: string
  ): { root: string; cwd: string } => {
    const root = join(tree, folder);
    const repo = join(root, 'rosetta_dev-scripts');
    const cwd = join(repo, 'pkg');
    mkdirSync(join(repo, '.git'), { recursive: true });
    mkdirSync(cwd, { recursive: true });
    return { root, cwd };
  };

  const opts = (
    cwd: string,
    home: string,
    ceiling: string
  ): { cwd: string; homeDir: string; ceiling: string } => ({
    cwd,
    homeDir: home,
    ceiling
  });

  it('hashes the workspace and hides that path from config', () => {
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const { cwd } = workspace(tree, 'sentinel-private');
    const client = resolveClientTarget({}, cwd, home, tree);
    expect(existsSync(client.tokenFile)).toBe(false);
    const config = loadConfig({}, opts(cwd, home, tree));
    expect(config.instanceId).toMatch(/^[0-9a-f]{16}$/);
    expect(config.instanceId).not.toContain('sentinel');
    expect(config.storePath.startsWith(home)).toBe(true);
    expect(config.storePath).not.toContain('sentinel-private');
    expect(config.port).toBeGreaterThanOrEqual(20000);
    expect(config.port).toBeLessThan(40000);
    expect(config.bindHost).toBe('127.0.0.1');
    expect(statSync(join(config.storePath, '..')).mode & 0o777).toBe(0o700);
    expect(statSync(client.tokenFile).mode & 0o777).toBe(0o600);
    expect(JSON.stringify(config)).not.toContain('sentinel-private');
    const again = loadConfig({}, opts(cwd, home, tree));
    expect(again.token).toBe(config.token);
    expect(again.port).toBe(config.port);
  });

  it('separates two workspaces and shares a parent across repos', () => {
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const first = workspace(tree, 'ws-a');
    const second = workspace(tree, 'ws-b');
    const a = resolveLayout({}, first.cwd, home, tree);
    const b = resolveLayout({}, second.cwd, home, tree);
    expect(a.instanceId).not.toBe(b.instanceId);
    expect(a.dataDir).not.toBe(b.dataDir);
    expect(a.port).not.toBe(b.port);

    const sibling = join(first.root, 'other-repo');
    mkdirSync(join(sibling, '.git'), { recursive: true });
    const shared = resolveLayout({}, sibling, home, tree);
    expect(shared.instanceId).toBe(a.instanceId);
    expect(resolveWorkspaceRoot(sibling, {}, tree)).toBe(
      resolveWorkspaceRoot(first.cwd, {}, tree)
    );
  });

  it('treats all.code-workspace as the workspace marker', () => {
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const root = join(tree, 'marked');
    const cwd = join(root, 'app');
    mkdirSync(join(cwd, '.git'), { recursive: true });
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'all.code-workspace'), '{}\n');
    expect(resolveWorkspaceRoot(cwd, {}, tree)).toBe(
      resolveWorkspaceRoot(root, {}, tree)
    );
    const layout = resolveLayout({}, cwd, home, tree);
    expect(layout.instanceId).not.toContain('marked');
  });

  it('does not walk above the ceiling to another marker or git dir', () => {
    const tree = make('arl-tree-');
    const outside = join(tree, 'outside-sentinel');
    const box = join(outside, 'box');
    const cwd = join(box, 'plain');
    mkdirSync(join(outside, '.git'), { recursive: true });
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(outside, 'all.code-workspace'), '{}\n');
    const found = resolveWorkspaceRoot(cwd, {}, box);
    expect(found).toBe(realpathSync(cwd));
    expect(found).not.toBe(realpathSync(outside));
  });

  it('stops at the filesystem root when nothing marks a workspace', () => {
    expect(resolveWorkspaceRoot('/', {})).toBe('/');
  });

  it('honors explicit instance, port, data dir, token, and bind', () => {
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const custom = join(tree, 'custom-data');
    mkdirSync(custom, { recursive: true });
    chmodSync(custom, 0o755);
    const { cwd } = workspace(tree, 'sentinel-private');
    const config = loadConfig(
      {
        ACTIONS_RUN_LIST_INSTANCE: 'alpha-1',
        ACTIONS_RUN_LIST_PORT: ' 34567 ',
        ACTIONS_RUNS_DIR: custom,
        ACTIONS_RUN_LIST_BIND: ' localhost ',
        ACTIONS_RUN_LIST_TOKEN: 'env-token'
      },
      opts(cwd, home, tree)
    );
    expect(config.instanceId).toBe('alpha-1');
    expect(config.port).toBe(34567);
    expect(config.bindHost).toBe('localhost');
    expect(config.token).toBe('env-token');
    expect(config.storePath).toBe(join(realpathSync(custom), 'runs.sqlite'));
    expect(existsSync(join(custom, 'token'))).toBe(false);
    expect(statSync(custom).mode & 0o777).toBe(0o755);
    expect(JSON.stringify(config)).not.toContain('sentinel');

    const other = workspace(tree, 'ws-b');
    const shared = resolveLayout(
      { ACTIONS_RUN_LIST_INSTANCE: 'alpha-1' },
      other.cwd,
      home,
      tree
    );
    const first = resolveLayout(
      { ACTIONS_RUN_LIST_INSTANCE: 'alpha-1' },
      cwd,
      home,
      tree
    );
    expect(shared.instanceId).toBe(first.instanceId);
    expect(shared.port).toBe(first.port);
    expect(shared.dataDir).toBe(first.dataDir);
  });

  it('treats blank overrides as unset and still isolates the path', () => {
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const { cwd } = workspace(tree, 'sentinel-private');
    const missing = join(tree, 'missing-sentinel');
    const config = loadConfig(
      {
        ACTIONS_RUN_LIST_INSTANCE: '',
        ACTIONS_RUN_LIST_PORT: '  ',
        ACTIONS_RUNS_DIR: '   ',
        ACTIONS_RUN_LIST_BIND: '',
        ACTIONS_RUN_LIST_TOKEN: '',
        ACTIONS_RUN_LIST_WORKSPACE: `  ${missing}  `
      },
      opts(cwd, home, tree)
    );
    expect(config.instanceId).toMatch(/^[0-9a-f]{16}$/);
    expect(config.storePath).not.toContain('missing-sentinel');
    expect(config.storePath).not.toContain('sentinel-private');
    expect(existsSync(config.storePath.replace(/runs\.sqlite$/, 'token'))).toBe(
      true
    );
    const blankWorkspace = loadConfig(
      { ACTIONS_RUN_LIST_WORKSPACE: '   ' },
      opts(cwd, home, tree)
    );
    const fromCheckout = loadConfig({}, opts(cwd, home, tree));
    expect(blankWorkspace.instanceId).toBe(fromCheckout.instanceId);
  });

  it('rejects a non-loopback bind, a bad port, and a bad instance id', () => {
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const { cwd } = workspace(tree, 'sentinel-private');
    const base = opts(cwd, home, tree);
    expect(() =>
      loadConfig({ ACTIONS_RUN_LIST_BIND: '0.0.0.0' }, base)
    ).toThrow(/loopback only/);
    try {
      loadConfig({ ACTIONS_RUN_LIST_BIND: '0.0.0.0' }, base);
    } catch (err) {
      expect(err instanceof Error ? err.message : '').not.toContain('sentinel');
    }
    expect(() => loadConfig({ ACTIONS_RUN_LIST_PORT: 'nope' }, base)).toThrow(
      /1 to 65535/
    );
    expect(() => loadConfig({ ACTIONS_RUN_LIST_PORT: '0' }, base)).toThrow(
      /1 to 65535/
    );
    expect(() => loadConfig({ ACTIONS_RUN_LIST_PORT: '65536' }, base)).toThrow(
      /1 to 65535/
    );
    expect(() =>
      loadConfig({ ACTIONS_RUN_LIST_INSTANCE: '../SecretName' }, base)
    ).toThrow(/lowercase letters/);
    try {
      loadConfig({ ACTIONS_RUN_LIST_INSTANCE: '../SecretName' }, base);
    } catch (err) {
      expect(err instanceof Error ? err.message : '').not.toContain(
        'SecretName'
      );
    }
  });

  it('formats origins and shell quotes without dropping characters', () => {
    expect(formatOrigin('127.0.0.1', 9)).toBe('http://127.0.0.1:9');
    expect(formatOrigin('::1', 9)).toBe('http://[::1]:9');
    expect(shellSingleQuote("a'b")).toBe("'a'\\''b'");
    const tree = make('arl-tree-');
    const home = make('arl-home-');
    const { cwd } = workspace(tree, 'ws-a');
    const target = resolveClientTarget(
      { ACTIONS_RUN_LIST_BIND: '::1', ACTIONS_RUN_LIST_PORT: '21000' },
      cwd,
      home,
      tree
    );
    expect(target.url).toBe('http://[::1]:21000/runs');
    const missingId = instanceIdFromWorkspace(join(tree, 'missing-sentinel'));
    expect(missingId).not.toContain('missing');
  });
});
