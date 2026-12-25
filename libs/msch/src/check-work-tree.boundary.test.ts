import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkWorkTree } from "./check-work-tree.ts";

/** @hime5 msch.test.check-work-tree.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.check-work-tree.committed */
const COMMITTED: Readonly<Record<string, string>> = {
  "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
  "AGENTS.md": "# fixture\n\nIt holds one library.\n",
  "docs/kept.md": "# Kept\n",
};

/** @hime5 msch.test.check-work-tree.committed-repository */
const committedRepository = Effect.gen(function* committedRepository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(COMMITTED);
  yield* fixtures.symlink("docs/kept.md", files.join(root, "kept-link.md"));
  yield* fixtures.commitAll(root);
  yield* fixtures.commit(root);
  return root;
});

/** @hime5 msch.test.check-work-tree.edited-repository */
const editedRepository = Effect.gen(function* editedRepository() {
  const fixtures = yield* FixtureFiles;
  const files = yield* RepositoryFiles;
  const root = yield* committedRepository;
  yield* files.removeFile(files.join(root, "docs/kept.md"));
  yield* fixtures.symlink("AGENTS.md", files.join(root, "CLAUDE.md"));
  yield* fixtures.symlink("nowhere.md", files.join(root, "dangling.md"));
  yield* fixtures.writeFile(files.join(root, ".claude/commands/deploy.md"), "Deploy it.\n");
  return root;
});

const onlyGitOf = (
  root: string,
  files: RepositoryFiles["Service"],
): RepositoryFiles["Service"] => ({
  ...files,
  gitOutput: (directory, args): ReturnType<RepositoryFiles["Service"]["gitOutput"]> => {
    if (directory === root) {
      return files.gitOutput(directory, args);
    }
    return Effect.succeedNone;
  },
});

const problemsIn = Effect.fn(function* problemsIn(root: string) {
  const files = yield* RepositoryFiles;
  const problems = yield* checkWorkTree(root).pipe(
    Effect.provideService(RepositoryFiles, onlyGitOf(root, files)),
  );
  return pipe(
    sortProblems(problems),
    Arr.map(({ file, rule }) => `${rule} ${files.relative(root, file)}`),
  );
});

/** @hime5 msch.test.check-work-tree.staging-changes-no-verdict */
const stagingChangesNoVerdict = Effect.gen(function* stagingChangesNoVerdict() {
  const fixtures = yield* FixtureFiles;
  const root = yield* editedRepository;
  const before = yield* problemsIn(root);
  yield* fixtures.commitAll(root);
  const after = yield* problemsIn(root);

  expect(before).toStrictEqual(after);
  expect(after).toContain("dangling-link dangling.md");
  expect(after).toContain("dangling-link kept-link.md");
  expect(after).toContain("project-claude-extensions .claude/commands/deploy.md");
  expect(after).not.toContain("claude-md-link CLAUDE.md");
});

layer(Layer.mergeAll(fixtureLayer, platformLayer))("the checks of the work tree", (it) => {
  it.effect(
    "find the same problems before and after git add",
    () => stagingChangesNoVerdict,
    TIMEOUT,
  );
});
