import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "#/shared/lib/repository.test.support.ts";

import { checkOwnerNames } from "./owner-names.ts";

const ORIGIN = "https://github.com/example-org/tools.git";
const ANY_OWNER =
  'export default { msch: { publish: { installSize: "1 MB", anyOwner: true } } };\n';
const OWNED = 'export default { msch: { publish: { installSize: "1 MB" } } };\n';
const MANIFEST = `{
  "name": "@r_example-org/checker",
  "description": "A check policy",
  "dependencies": { "@r_example-org/kit": "1.0.0" }
}\n`;
const NAMED_SOURCE = Arr.join("\n")([
  'import { read } from "@r_example-org/kit/fs";',
  'export const SCOPE = "@example-org/";',
  'export const HINT = "Use read from @r_example-org/kit/fs.";',
  'export const SKILLS = "example-org/skills";',
  "",
]);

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

const flagsTheOwnerInTheDescription = Effect.gen(function* flagsTheOwnerInTheDescription() {
  const findings = yield* findingsFor({
    "libs/checker/package.json":
      '{ "name": "@r_example-org/checker", "description": "example-org\'s check policy" }\n',
    "libs/checker/vite.config.ts": ANY_OWNER,
  });

  expect(findings).toStrictEqual(["libs/checker/package.json:1 owner-name"]);
});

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
