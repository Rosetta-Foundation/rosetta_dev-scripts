import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { IRunListConfig } from '../types.js';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const INSTANCE_ID = /^[a-z0-9](?:[a-z0-9-]{0,62})$/;

/**
 * Thrown when a write would replace a run owned by another workspace
 * instance. The message is fixed so it cannot echo paths or tokens.
 */
export class InstanceBoundaryError extends Error {
  constructor() {
    super('run belongs to a different workspace instance');
    this.name = 'InstanceBoundaryError';
  }
}

export type InstanceLayout = {
  instanceId: string;
  dataDir: string;
  tokenFile: string;
  storePath: string;
  bindHost: string;
  port: number;
};

export type ClientTarget = {
  url: string;
  tokenFile: string;
  instanceId: string;
};

export type InstanceResolveOptions = {
  cwd?: string;
  homeDir?: string;
  /**
   * Highest directory the workspace walk may enter. The server omits
   * this and stops at the filesystem root. Tests pass a fixture root
   * so the walk cannot attach to a real checkout.
   */
  ceiling?: string;
};

const canonical = (path: string): string => {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
};

/**
 * Refuse any bind address that is not loopback. `localhost` is allowed
 * because it resolves to loopback; every other name is rejected.
 */
export const assertLoopback = (host: string): void => {
  if (LOOPBACK_HOSTS.has(host) === false) {
    throw new Error(
      `Refusing to bind ${host}; actions-run-list listens on loopback only`
    );
  }
};

/** Origin used in listen logs and client URLs. Bracket IPv6 loopback. */
export const formatOrigin = (bindHost: string, port: number): string => {
  const host = bindHost === '::1' ? '[::1]' : bindHost;
  return `http://${host}:${port}`;
};

/** Single-quote a value for `eval` of the client env printer. */
export const shellSingleQuote = (value: string): string =>
  `'${value.replace(/'/g, `'\\''`)}'`;

const findGitRoot = (start: string, ceiling?: string): string | undefined => {
  let dir = canonical(start);
  const limit = ceiling === undefined ? undefined : canonical(ceiling);
  for (;;) {
    if (existsSync(join(dir, '.git')) === true) {
      return dir;
    }
    if (limit !== undefined && dir === limit) {
      return undefined;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
};

const containsWorkspaceMarker = (dir: string): boolean =>
  existsSync(join(dir, 'all.code-workspace')) === true ||
  existsSync(join(dir, 'rosetta_dev-scripts')) === true;

/**
 * Directory hashed into the default instance id. An explicit
 * ACTIONS_RUN_LIST_WORKSPACE wins. Otherwise this is the nearest
 * directory that contains `rosetta_dev-scripts` or
 * `all.code-workspace`. The path is a local key only and is not stored
 * on runs, logs, or HTML.
 */
export const resolveWorkspaceRoot = (
  cwd: string,
  env: NodeJS.ProcessEnv,
  ceiling?: string
): string => {
  const fromEnv = env.ACTIONS_RUN_LIST_WORKSPACE;
  if (fromEnv !== undefined && fromEnv.trim().length > 0) {
    return canonical(fromEnv.trim());
  }
  const start = canonical(cwd);
  const limit = ceiling === undefined ? undefined : canonical(ceiling);
  const gitRoot = findGitRoot(start, ceiling);
  const fallback = gitRoot ?? start;
  let current = fallback;
  for (;;) {
    if (containsWorkspaceMarker(current) === true) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return fallback;
    }
    if (limit !== undefined && current === limit) {
      return fallback;
    }
    current = parent;
  }
};

/** Opaque id. Callers must not persist the workspace path itself. */
export const instanceIdFromWorkspace = (workspaceRoot: string): string =>
  createHash('sha256')
    .update(canonical(workspaceRoot))
    .digest('hex')
    .slice(0, 16);

/** Stable unprivileged port so two instances do not share a listener. */
export const portFromInstance = (instanceId: string): number => {
  let hash = 0;
  for (let i = 0; i < instanceId.length; i += 1) {
    hash = (hash * 33 + instanceId.charCodeAt(i)) >>> 0;
  }
  return 20000 + (hash % 20000);
};

const parsePort = (raw: string | undefined, instanceId: string): number => {
  if (raw === undefined || raw.trim().length === 0) {
    return portFromInstance(instanceId);
  }
  if (/^[0-9]+$/.test(raw.trim()) === false) {
    throw new Error('ACTIONS_RUN_LIST_PORT must be an integer from 1 to 65535');
  }
  const port = Number(raw.trim());
  if (port < 1 || port > 65535) {
    throw new Error('ACTIONS_RUN_LIST_PORT must be an integer from 1 to 65535');
  }
  return port;
};

const resolveInstanceId = (
  env: NodeJS.ProcessEnv,
  workspaceRoot: string
): string => {
  const explicit = env.ACTIONS_RUN_LIST_INSTANCE;
  if (explicit === undefined || explicit.length === 0) {
    return instanceIdFromWorkspace(workspaceRoot);
  }
  if (INSTANCE_ID.test(explicit) === false) {
    throw new Error(
      'ACTIONS_RUN_LIST_INSTANCE must be 1-63 characters: lowercase letters, digits, and hyphens'
    );
  }
  return explicit;
};

/**
 * Port, data directory, and token path for one workspace instance.
 * Does not create the directory or the token.
 */
export const resolveLayout = (
  env: NodeJS.ProcessEnv,
  cwd: string,
  homeDir: string,
  ceiling?: string
): InstanceLayout => {
  const workspaceRoot = resolveWorkspaceRoot(cwd, env, ceiling);
  const instanceId = resolveInstanceId(env, workspaceRoot);
  const configuredDir = env.ACTIONS_RUNS_DIR;
  const dataDir =
    configuredDir !== undefined && configuredDir.trim().length > 0
      ? canonical(configuredDir.trim())
      : canonical(
          join(
            homeDir,
            '.local',
            'share',
            'rosetta',
            'actions-runs',
            instanceId
          )
        );
  const configuredHost = env.ACTIONS_RUN_LIST_BIND;
  const bindHost =
    configuredHost !== undefined && configuredHost.trim().length > 0
      ? configuredHost.trim()
      : '127.0.0.1';
  assertLoopback(bindHost);
  return {
    instanceId,
    dataDir,
    tokenFile: join(dataDir, 'token'),
    storePath: join(dataDir, 'runs.sqlite'),
    bindHost,
    port: parsePort(env.ACTIONS_RUN_LIST_PORT, instanceId)
  };
};

const readOrCreateToken = (dir: string, tightenDir: boolean): string => {
  mkdirSync(dir, { recursive: true });
  if (tightenDir === true) {
    chmodSync(dir, 0o700);
  }
  const path = join(dir, 'token');
  if (existsSync(path) === true) {
    const existing = readFileSync(path, 'utf8').trim();
    if (existing.length > 0) {
      return existing;
    }
  }
  const token = randomBytes(32).toString('hex');
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return token;
};

/**
 * Server config. Creates the instance data directory and token file
 * when ACTIONS_RUN_LIST_TOKEN is unset. The workspace path is not
 * copied onto the config.
 */
export const loadConfig = (
  env: NodeJS.ProcessEnv = process.env,
  opts: InstanceResolveOptions = {}
): IRunListConfig => {
  const cwd = opts.cwd ?? process.cwd();
  const homeDir = opts.homeDir ?? homedir();
  const layout = resolveLayout(env, cwd, homeDir, opts.ceiling);
  const configured = env.ACTIONS_RUN_LIST_TOKEN;
  const defaultDir =
    env.ACTIONS_RUNS_DIR === undefined ||
    env.ACTIONS_RUNS_DIR.trim().length === 0;
  const token =
    configured !== undefined && configured.length > 0
      ? configured
      : readOrCreateToken(layout.dataDir, defaultDir);
  return configFor(layout, token);
};

/** Resolve the same instance locally without reading or creating HTTP credentials. */
export const loadWriterConfig = (): IRunListConfig =>
  configFor(resolveLayout(process.env, process.cwd(), homedir()), '');

const configFor = (layout: InstanceLayout, token: string): IRunListConfig => {
  return {
    bindHost: layout.bindHost,
    port: layout.port,
    token,
    storePath: layout.storePath,
    instanceId: layout.instanceId,
    staleAfterMs: 15 * 60 * 1000,
    etaMinSamples: 3,
    etaSampleSize: 20,
    progressNotesCap: 80,
    statusReasonMaxChars: 200
  };
};

/**
 * URL and token-file path for emitters. Does not create a token, so a
 * down server stays a skip instead of minting a second credential.
 */
export const resolveClientTarget = (
  env: NodeJS.ProcessEnv,
  cwd: string,
  homeDir: string,
  ceiling?: string
): ClientTarget => {
  const layout = resolveLayout(env, cwd, homeDir, ceiling);
  return {
    url: `${formatOrigin(layout.bindHost, layout.port)}/runs`,
    tokenFile: layout.tokenFile,
    instanceId: layout.instanceId
  };
};
