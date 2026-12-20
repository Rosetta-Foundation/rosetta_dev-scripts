import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { layDownRootConfig } from '../services/config-files.service';

it('keeps Bridge discovery and billing boundaries on setup and refresh', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'rosetta-bridge-'));
  try {
    for (let pass = 0; pass < 2; pass++) {
      layDownRootConfig(root);
      const read = (name: string) => readFileSync(path.join(root, name), 'utf8');
      expect(read('AGENTS.md')).toContain('get_bridge_info');
      expect(read('AGENTS.md')).toContain('bridge-delegation.json');
      const brief = read('CLAUDE.md');
      for (const marker of [
        'get_bridge_info',
        'rosetta chat --bridge --workers cursor',
        'separately billed direct xAI',
        'wait_for_agent',
        'get_agent_usage',
        'Ready Room',
        '~/.config/rosetta/bridge-delegation.json',
        'cursorTeamId',
        'delegateByDefault',
        'local-only'
      ]) {
        expect(brief).toContain(marker);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
