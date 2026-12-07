import { readFileSync } from 'fs';
import path from 'path';

const repoRoot = path.join(__dirname, '..', '..', '..');
const templates = path.join(
  repoRoot,
  'team-setup',
  'templates',
  'root'
);

const read = (filePath: string): string => readFileSync(filePath, 'utf8');

const CLAUDE_SCRIPT =
  '.claude/skills/pr-approve-watch/scripts/watch-pr-approve.sh';
const CURSOR_SCRIPT =
  '.cursor/skills/pr-approve-watch/scripts/watch-pr-approve.sh';

const RULE_DESCRIPTION =
  'Default: background-watch PRs for human Approve proceed signal (GHA merges when the workflow is active; local Addi merge when it is explicitly disabled)';

/**
 * Files a new laptop installs or that agents treat as the merge rule.
 * Each must state the disabled-workflow fallback without assuming an
 * unknown Actions state is disabled.
 */
const authorityFiles = [
  path.join(templates, '.claude/rules/pr-approve-watch.md'),
  path.join(templates, '.cursor/rules/pr-approve-watch.mdc'),
  path.join(templates, '.claude/skills/pr-approve-watch/SKILL.md'),
  path.join(templates, '.cursor/skills/pr-approve-watch/SKILL.md'),
  path.join(templates, '.claude/commands/watch-pr-approve.md'),
  path.join(templates, '.cursor/rules/command-watch-pr-approve.mdc'),
  path.join(templates, '.claude/skills/sdlc-drop/SKILL.md'),
  path.join(templates, '.cursor/skills/sdlc-drop/SKILL.md'),
  path.join(templates, 'CLAUDE.md'),
  path.join(templates, 'AGENTS.md'),
  path.join(repoRoot, 'README.md'),
  path.join(repoRoot, 'CHANGELOG.md'),
  path.join(repoRoot, 'team-setup/docs/addi-pr-automation-standard.md')
];

const requiredPhrases = [
  'ADDI_MERGE_ON_APPROVE',
  'disabled_manually',
  'disabled_inactivity',
  'disabled_fork',
  'headRefOid',
  'required checks',
  '--admin',
  'Unknown workflow state is not disabled'
];

describe('Addi merge approval fallback templates', () => {
  it('states the same merge rule in Cursor and Claude templates', () => {
    for (const filePath of authorityFiles) {
      const text = read(filePath);
      const flat = text.replace(/\s+/g, ' ');
      for (const phrase of requiredPhrases) {
        expect(flat).toContain(phrase);
      }
      expect(text).not.toMatch(/roustalski|\/Users\//i);
    }
  });

  it('keeps the Cursor skill identical to Claude except its script path', () => {
    const claude = read(
      path.join(templates, '.claude/skills/pr-approve-watch/SKILL.md')
    );
    const cursor = read(
      path.join(templates, '.cursor/skills/pr-approve-watch/SKILL.md')
    );
    expect(claude).toContain(CLAUDE_SCRIPT);
    expect(cursor).toContain(CURSOR_SCRIPT);
    expect(cursor).toBe(claude.split(CLAUDE_SCRIPT).join(CURSOR_SCRIPT));
    expect(claude).not.toContain('stop after triage');
    expect(cursor).not.toContain('stop after triage');
  });

  it('mirrors the Claude rule and command into the committed Cursor copies', () => {
    const claudeRule = read(
      path.join(templates, '.claude/rules/pr-approve-watch.md')
    ).trimEnd();
    const cursorRule = read(
      path.join(templates, '.cursor/rules/pr-approve-watch.mdc')
    );
    expect(cursorRule).toContain(claudeRule);
    expect(cursorRule).toContain(`description: "${RULE_DESCRIPTION}"`);

    const service = read(
      path.join(
        repoRoot,
        'team-setup/src/services/config-files.service.ts'
      )
    );
    expect(service).toContain(RULE_DESCRIPTION);

    const command = read(
      path.join(templates, '.claude/commands/watch-pr-approve.md')
    ).trimEnd();
    const commandRule = read(
      path.join(templates, '.cursor/rules/command-watch-pr-approve.mdc')
    );
    expect(commandRule).toContain(command);
    expect(commandRule).toContain('alwaysApply: false');
  });

  it('keeps the two sdlc-drop skill copies identical', () => {
    const claude = read(
      path.join(templates, '.claude/skills/sdlc-drop/SKILL.md')
    );
    const cursor = read(
      path.join(templates, '.cursor/skills/sdlc-drop/SKILL.md')
    );
    expect(cursor).toBe(claude);
  });
});
