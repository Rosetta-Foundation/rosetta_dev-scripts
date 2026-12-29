# Application source audit · December 28, 2026

Scope covers the six Rosetta Foundation repositories visible to the installation. These are snapshots of the default branches before the Ready Room migration. Counts refer to unique tracked TypeScript files explicitly listed by at least one compiler project. They measure coverage of the file list, not successful compilation.

| Repository and revision | Included / tracked | Findings and next action |
| --- | ---: | --- |
| [Ready Room](https://github.com/Rosetta-Foundation/rosetta_ready_room/tree/a9875ba) | 11 / 11 | The server had strict checking. All 11 browser modules were JavaScript outside the compiler. [Issue 31](https://github.com/Rosetta-Foundation/rosetta_ready_room/issues/31) covers the browser, build and CI. Evaluate the local rehearsal server, selection grants and MCP companion separately before extending them. |
| [Chronicle](https://github.com/Rosetta-Foundation/rosetta_chronicle/tree/a3da2d9) | 202 / 202 | The CLI build runs TypeScript in CI. Convert the handwritten browser entry in `examples/temporal-replay.js` to TypeScript and check it with DOM libraries. The example builder, Jest config, build helper and benchmark are tooling. |
| [CLI](https://github.com/Rosetta-Foundation/rosetta_cli/tree/78d28d0) | 48 / 48 | The main CLI and prototype bridge have strict projects. The root CI build covers the CLI. Add the nested bridge build and test project to CI. JavaScript is confined to Jest config and offline test doubles. |
| [Wayfinder](https://github.com/Rosetta-Foundation/rosetta_wayfinder/tree/995158d) | 98 / 99 | Both UI entry points are TypeScript. Add `vite.ready-room.ts` to the Node tooling project and check that project explicitly in CI. Jest configuration is tooling. |
| [Developer scripts](https://github.com/Rosetta-Foundation/rosetta_dev-scripts/tree/913953c) | 250 / 273 | All 23 omitted files are under `__tests__`. Add test project coverage and run the nested merge webhook project in CI. Extract the inline browser logic in `actions-run-list/src/utils/render-html.ts` into a checked source module. Jest configuration, launch and status scripts and their tests are tooling. |
| [Docs](https://github.com/Rosetta-Foundation/rosetta_docs/tree/62dba7d) | 0 / 0 | No tracked JavaScript or TypeScript application source found. |

## Method and limits

1. Enumerate tracked paths with `git ls-tree -r --name-only <revision>`. Check JavaScript and TypeScript extensions including JSX, TSX, CommonJS and ES modules. Inspect script elements and entry points, including HTML assembled by code.
2. For each tracked tsconfig, run TypeScript 7.1.2 with `tsc --showConfig -p <file>`. Resolve the reported paths relative to that project, take the union and compare with tracked TypeScript paths. All projects had strict mode enabled directly or through inheritance. None enabled allowJs or noCheck.
3. Compare root build scripts with workflow steps and review exceptions by purpose. A compiler can also follow imports beyond its explicit roots. The inventory does not prove the absence of dynamically constructed scripts or verify each workflow on a runner.

This audit excludes private worktrees, installed dependencies, untracked files and other organizations. The [shared source rule](../templates/root/.claude/rules/code-style.md) defines the policy. Updating a workspace template alone does not install CI checks in other repositories.
