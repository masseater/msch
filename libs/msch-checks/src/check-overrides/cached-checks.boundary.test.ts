import { layer } from "@effect/vitest";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { cacheDirectoryOf, RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import type { Scope } from "effect";
import { expect } from "vite-plus/test";

import { checkComments } from "#/ban-comments/index.ts";
import { checkSkillEnumerations } from "#/check-skill-enumerations/index.ts";

import { checkRestrictedRules, checkTypeExemptions } from "./index.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.test.cached-checks.lockfile */
const LOCKFILE = { "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" } as const;

/** @hime5 msch.test.cached-checks.settle-time */
const SETTLE_TIME = "20 millis";

/** @hime5 msch.test.cached-checks.cache-tool */
const CACHE_TOOL = "repo-kit";

/** @hime5 msch.test.cached-checks.results-directory */
const RESULTS_DIRECTORY = "results";

/** @hime5 msch.test.cached-checks.check */
type Check = (root: string) => Effect.Effect<readonly Problem[], never, RepositoryFiles>;

/** @hime5 msch.test.cached-checks.change */
type Change = (root: string) => Effect.Effect<void, never, FixtureFiles | RepositoryFiles>;

/** @hime5 msch.test.cached-checks.change-case */
interface ChangeCase {
  readonly name: string;
  readonly change: Change;
  readonly changesFindings: boolean;
}

/** @hime5 msch.test.cached-checks.checked-files */
interface CheckedFiles {
  readonly name: string;
  readonly check: Check;
  readonly files: Readonly<Record<string, string>>;
  readonly changes: readonly ChangeCase[];
}

/** @hime5 msch.test.cached-checks.compared-run */
interface ComparedRun {
  readonly before: readonly string[];
  readonly cached: readonly string[];
  readonly full: readonly string[];
}

const written =
  (name: string, text: string): Change =>
  (root) =>
    Effect.gen(function* write() {
      const fixtures = yield* FixtureFiles;
      const files = yield* RepositoryFiles;
      yield* fixtures.writeFile(files.join(root, name), text);
    });

const removed =
  (name: string): Change =>
  (root) =>
    Effect.gen(function* remove() {
      const files = yield* RepositoryFiles;
      yield* files.removeFile(files.join(root, name));
    });

const unchanged: Change = () => Effect.void;

const findingsOf = (
  check: Check,
  root: string,
): Effect.Effect<readonly string[], never, RepositoryFiles> =>
  Effect.gen(function* findings() {
    const files = yield* RepositoryFiles;
    const problems = yield* check(root);
    return pipe(
      sortProblems(problems),
      Arr.map(
        (problem) =>
          `${files.relative(root, problem.file)}:${String(problem.line)} ${problem.rule}`,
      ),
    );
  });

const withoutResults = (root: string): Effect.Effect<void, never, RepositoryFiles> =>
  Effect.gen(function* clear() {
    const files = yield* RepositoryFiles;
    const directory = files.join(root, ...cacheDirectoryOf(CACHE_TOOL), RESULTS_DIRECTORY);
    const stored = yield* files.walkDirectory(directory);
    yield* Effect.forEach(stored, (name) => files.removeFile(files.join(directory, name)), {
      concurrency: 1,
      discard: true,
    });
  });

const comparedRun = (
  checked: CheckedFiles,
  change: Change,
): Effect.Effect<ComparedRun, never, FixtureFiles | RepositoryFiles | Scope.Scope> =>
  Effect.gen(function* compare() {
    const root = yield* gitRepositoryWith({ ...LOCKFILE, ...checked.files });
    yield* Effect.sleep(SETTLE_TIME);
    const before = yield* findingsOf(checked.check, root);
    yield* change(root);
    yield* Effect.sleep(SETTLE_TIME);
    const cached = yield* findingsOf(checked.check, root);
    yield* withoutResults(root);
    const full = yield* findingsOf(checked.check, root);
    return { before, cached, full };
  });

const skill = (name: string): string =>
  `---\nname: ${name}\ndescription: Use it.\n---\n\n# ${name}\n`;

/** @hime5 msch.test.cached-checks.checks */
const CHECKS: readonly CheckedFiles[] = [
  {
    name: "checkTypeExemptions",
    check: checkTypeExemptions,
    files: {
      "src/a.ts": 'export const A = { from: "lib", name: "Node" };\n',
      "src/b.ts": "export const B = 1;\n",
    },
    changes: [
      { name: "nothing changed", change: unchanged, changesFindings: false },
      {
        name: "one file was edited",
        change: written("src/b.ts", 'export const B = { from: "package", name: "Effect" };\n'),
        changesFindings: true,
      },
      {
        name: "a file was added",
        change: written("src/c.ts", 'export const C = { from: "file", name: "Table" };\n'),
        changesFindings: true,
      },
      { name: "a file was removed", change: removed("src/a.ts"), changesFindings: true },
    ],
  },
  {
    name: "checkRestrictedRules",
    check: checkRestrictedRules,
    files: {
      "lint.json": '{ "rules": { "no-restricted-imports": "error" } }\n',
      "src/b.ts": "export const B = 1;\n",
    },
    changes: [
      { name: "nothing changed", change: unchanged, changesFindings: false },
      {
        name: "one file was edited",
        change: written("src/b.ts", 'export const B = "no-restricted-globals";\n'),
        changesFindings: true,
      },
      {
        name: "a file was added",
        change: written("other.json", '{ "rules": { "no-restricted-syntax": "error" } }\n'),
        changesFindings: true,
      },
      { name: "a file was removed", change: removed("lint.json"), changesFindings: true },
    ],
  },
  {
    name: "checkComments",
    check: (root) => Effect.orDie(checkComments(root)),
    files: {
      "src/a.ts": "// keep\nexport const A = 1;\n",
      "src/b.ts": "export const B = 1;\n",
    },
    changes: [
      { name: "nothing changed", change: unchanged, changesFindings: false },
      {
        name: "one file was edited",
        change: written("src/b.ts", "// says what the code says\nexport const B = 1;\n"),
        changesFindings: true,
      },
      {
        name: "a file was added",
        change: written("scripts/run.sh", "# what it runs\necho run\n"),
        changesFindings: true,
      },
      { name: "a file was removed", change: removed("src/a.ts"), changesFindings: true },
      {
        name: "the settings changed",
        change: written(
          "vite.config.ts",
          'export default { comments: { allow: [{ files: ["src/**"], text: "keep" }] } };\n',
        ),
        changesFindings: true,
      },
    ],
  },
  {
    name: "checkSkillEnumerations",
    check: checkSkillEnumerations,
    files: {
      "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
      "package.json": '{ "name": "example", "private": true }\n',
      "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
      "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample" }\n',
      "plugins/sample/skills/alpha-check/SKILL.md": skill("alpha-check"),
      "plugins/sample/skills/beta-check/SKILL.md": skill("beta-check"),
      "plugins/sample/skills/gamma-check/SKILL.md": skill("gamma-check"),
      "plugins/sample/skills/delta-check/SKILL.md": skill("delta-check"),
      "docs/maybe.md": "Run `alpha-check`、`beta-check`、`gamma-check` and `epsilon-check`.\n",
      "docs/guide.md": "Run `alpha-check`、`beta-check`、`gamma-check` and `delta-check`.\n",
      "docs/ok.md": "Run `alpha-check` and `beta-check`.\n",
    },
    changes: [
      { name: "nothing changed", change: unchanged, changesFindings: false },
      {
        name: "one file was edited",
        change: written(
          "docs/ok.md",
          "Run `alpha-check`、`beta-check`、`gamma-check`、`delta-check`.\n",
        ),
        changesFindings: true,
      },
      {
        name: "a file was added",
        change: written(
          "docs/more.md",
          "Run `alpha-check`、`beta-check`、`gamma-check`、`delta-check`.\n",
        ),
        changesFindings: true,
      },
      { name: "a file was removed", change: removed("docs/guide.md"), changesFindings: true },
      {
        name: "the settings changed",
        change: written("plugins/sample/skills/epsilon-check/SKILL.md", skill("epsilon-check")),
        changesFindings: true,
      },
    ],
  },
];

const checkedCase = (
  checked: CheckedFiles,
  each: ChangeCase,
): Effect.Effect<void, never, FixtureFiles | RepositoryFiles | Scope.Scope> =>
  Effect.gen(function* checkCase() {
    const run = yield* comparedRun(checked, each.change);

    expect(run.cached).toStrictEqual(run.full);
    expect(String(run.cached) !== String(run.before)).toBe(each.changesFindings);
  });

/** @hime5 msch.test.cached-checks.cases */
const CASES = pipe(
  CHECKS,
  Arr.flatMap((checked) =>
    pipe(
      checked.changes,
      Arr.map((each) => ({
        title: `${checked.name} matches a full run after ${each.name}`,
        checked,
        each,
      })),
    ),
  ),
);

layer(fixtureLayer, { excludeTestServices: true })("cached per-file checks", (it) => {
  it.effect.each(CASES)("$title", ({ checked, each }) => checkedCase(checked, each));
});
