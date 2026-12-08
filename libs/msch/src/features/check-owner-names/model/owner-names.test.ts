import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOwnerNames } from "./owner-names.ts";

/**
 * Git remote that makes example-org the repository owner.
 * @hime5 msch.test.owner-names.origin
 */
const ORIGIN = "https://github.com/example-org/tools.git";

/**
 * Workspace config that publishes the package for any owner, turning the owner-name check on.
 * @hime5 msch.test.owner-names.any-owner-config
 */
const ANY_OWNER =
  'export default { msch: { publish: { installSize: "1 MB", anyOwner: true } } };\n';

/**
 * Workspace config of a package published only for its owner, which the check skips.
 * @hime5 msch.test.owner-names.owned-config
 */
const OWNED = 'export default { msch: { publish: { installSize: "1 MB" } } };\n';

/**
 * Package manifest whose own name and dependency carry the owner's scope, which is allowed.
 * @hime5 msch.test.owner-names.manifest
 */
const MANIFEST = `{
  "name": "@r_example-org/checker",
  "description": "A check policy",
  "dependencies": { "@r_example-org/kit": "1.0.0" }
}\n`;

/**
 * Source that names the owner in an allowed import and in strings the check must flag.
 * @hime5 msch.test.owner-names.named-source
 */
const NAMED_SOURCE = Arr.join("\n")([
  'import { read } from "@r_example-org/kit/fs";',
  'export const SCOPE = "@example-org/";',
  'export const HINT = "Use read from @r_example-org/kit/fs.";',
  'export const SKILLS = "example-org/skills";',
  "",
]);

/** Runs the owner-name check on a repository owned by example-org with the given files. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const fixtures = yield* FixtureFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "root", "private": true }\n',
    ...files,
  });
  yield* fixtures.setOrigin(root, ORIGIN);
  const problems = yield* checkOwnerNames(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      ({ file, line, rule }) => `${repositoryFiles.relative(root, file)}:${String(line)} ${rule}`,
    ),
  );
});

/**
 * Checks that the owner's name is flagged in a README and strings but not in the package's own
 * scopes.
 * @hime5 msch.test.owner-names.flags-outside-scopes
 */
const flagsTheOwnerOutsideAllowedScopes = Effect.gen(function* flagsTheOwnerOutsideAllowedScopes() {
  const findings = yield* findingsFor({
    "libs/checker/package.json": MANIFEST,
    "libs/checker/vite.config.ts": ANY_OWNER,
    "libs/checker/src/index.ts": NAMED_SOURCE,
    "libs/checker/README.md": "# @r_example-org/checker\n\nThe checks of Example-Org.\n",
  });

  expect(findings).toStrictEqual([
    "libs/checker/README.md:3 owner-name",
    "libs/checker/src/index.ts:2 owner-name",
    "libs/checker/src/index.ts:4 owner-name",
  ]);
});

/**
 * Checks that the owner's name in the package description is flagged.
 * @hime5 msch.test.owner-names.flags-description
 */
const flagsTheOwnerInTheDescription = Effect.gen(function* flagsTheOwnerInTheDescription() {
  const findings = yield* findingsFor({
    "libs/checker/package.json":
      '{ "name": "@r_example-org/checker", "description": "example-org\'s check policy" }\n',
    "libs/checker/vite.config.ts": ANY_OWNER,
  });

  expect(findings).toStrictEqual(["libs/checker/package.json:1 owner-name"]);
});

/**
 * Checks that packages not published for any owner are not checked.
 * @hime5 msch.test.owner-names.leaves-owned-packages
 */
const leavesPackagesOfTheOwnerAlone = Effect.gen(function* leavesPackagesOfTheOwnerAlone() {
  const findings = yield* findingsFor({
    "libs/checker/package.json": MANIFEST,
    "libs/checker/vite.config.ts": OWNED,
    "libs/checker/src/index.ts": NAMED_SOURCE,
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("a package for any owner does not name its repository's owner", (it) => {
  it.effect(
    "flags the owner's name outside the scopes of the package and its dependencies",
    () => flagsTheOwnerOutsideAllowedScopes,
  );

  it.effect("flags the owner's name in the description", () => flagsTheOwnerInTheDescription);

  it.effect(
    "checks nothing in a package without msch.publish.anyOwner",
    () => leavesPackagesOfTheOwnerAlone,
  );
});
