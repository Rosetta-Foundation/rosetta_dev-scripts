import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { layDownRootConfig } from '../services/config-files.service';

it('leaves personal profiles opt-in and preserves them on config refresh', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rosetta-personal-profile-'));
  const profiles = [
    [
      '.cursor/rules/personal-agent.mdc',
      '---\nalwaysApply: true\n---\n\n# My personal profile\n'
    ],
    ['.grok/rules/personal-agent.md', '# My personal profile\n']
  ];

  try {
    layDownRootConfig(root);
    const instructions = readFileSync(path.join(root, 'AGENTS.md'), 'utf-8');
    for (const [relativePath, body] of profiles) {
      const target = path.join(root, relativePath);
      expect(instructions).toContain(relativePath);
      expect(existsSync(target)).toBe(false);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, body);
    }

    layDownRootConfig(root);
    for (const [relativePath, body] of profiles) {
      expect(readFileSync(path.join(root, relativePath), 'utf-8')).toBe(body);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
