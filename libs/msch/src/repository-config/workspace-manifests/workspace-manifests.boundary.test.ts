import { layer } from "@effect/vitest";
import { INSTALLED_LOCK_FILE } from "@r_masseater/msch-vocabulary";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import {
  FixtureFiles,
  fixtureLayer,
  gitRepositoryWith,
} from "@r_masseater/repo-kit/repository-fixtures";
import { Cause, ConfigProvider, Effect, Exit, Layer, Option, String as Str } from "effect";
import { expect } from "vite-plus/test";

import { plannedManifests, workspaceManifests } from "./workspace-manifests.ts";

/** @hime5 msch.test.workspace-manifests.kit-file */
const KIT_FILE = "libs/kit/package.json";

/** @hime5 msch.test.workspace-manifests.kit */
const KIT = `{
  "name": "@demo/kit",
  "version": "1.2.3",
  "description": "A kit.",
  "files": ["dist"],
  "exports": { ".": "./src/index.ts" },
  "dependencies": { "@demo/core": "workspace:*", "effect": "^4.0.0" },
  "devEngines": { "runtime": { "name": "node", "version": "26.0.0" } }
}
`;

/** @hime5 msch.test.workspace-manifests.uninstalled */
const UNINSTALLED = {
  ".gitignore": "node_modules\n",
  "pnpm-workspace.yaml": 'packages:\n  - "libs/*"\n',
  "package.json": '{ "name": "demo", "private": true, "type": "module" }\n',
  [KIT_FILE]: KIT,
  "libs/core/package.json": '{ "name": "@demo/core", "version": "0.4.0" }\n',
};

/** @hime5 msch.test.workspace-manifests.repository */
const REPOSITORY = {
  ...UNINSTALLED,
  [INSTALLED_LOCK_FILE]:
    "packages:\n  '@demo/kit@1.0.0': {}\n  'effect@4.0.0': {}\n  '@demo/local@file:libs/local': {}\n",
};

/** @hime5 msch.test.workspace-manifests.other-edits */
const OTHER_EDITS: readonly (readonly [string, string, string])[] = [
  ["dependency range", '"effect": "^4.0.0"', '"effect": "^4.1.0"'],
  ["version of a workspace dependency", '"workspace:*"', '"0.4.0"'],
  ["exported file", "./src/index.ts", "./src/main.ts"],
  ["list of published files", '["dist"]', '["dist", "src"]'],
  ["description", "A kit.", "The kit."],
  ["name", "@demo/kit", "@demo/case"],
  ["version in a nested field", "26.0.0", "26.1.0"],
  ["new script", '"files"', '"scripts": { "build": "vp pack" },\n  "files"'],
  ["spacing around the version", '"version": "1.2.3"', '"version":  "1.2.3"'],
  ["removed version", '  "version": "1.2.3",\n', ""],
];

const editedKit = Effect.fn(function* editedKit(root: string, from: string, to: string) {
  const fixtures = yield* FixtureFiles;
  yield* fixtures.writeFile(`${root}/${KIT_FILE}`, Str.replace(from, to)(KIT));
  return yield* workspaceManifests(root);
});

/** @hime5 msch.test.workspace-manifests.keeps-the-key-of-a-raise */
const keepsTheKeyOfARaise = Effect.gen(function* keepsTheKeyOfARaise() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const before = yield* workspaceManifests(root);
  const raised = yield* editedKit(root, "1.2.3", "2.0.0");

  expect(Option.getOrThrow(before).exclusions).toStrictEqual([
    "!libs/core/package.json",
    "!**/node_modules/@demo/core/package.json",
    "!libs/kit/package.json",
    "!**/node_modules/@demo/kit/package.json",
  ]);
  expect(raised).toStrictEqual(before);
});

const changesTheKeyAfter = Effect.fn(function* changesTheKeyAfter([, from, to]: readonly [
  string,
  string,
  string,
]) {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const before = yield* workspaceManifests(root);
  const edited = yield* editedKit(root, from, to);

  expect(edited).not.toStrictEqual(before);
});

/** @hime5 msch.test.workspace-manifests.tracks-the-version-of-an-installed-copy */
const tracksTheVersionOfAnInstalledCopy = Effect.gen(function* tracksTheVersionOfAnInstalledCopy() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const sameAsNpm = yield* editedKit(root, "1.2.3", "1.0.0");
  const copied = yield* editedKit(root, "@demo/kit", "@demo/local");
  const expected = ["!libs/core/package.json", "!**/node_modules/@demo/core/package.json"];

  expect(Option.getOrThrow(sameAsNpm).exclusions).toStrictEqual(expected);
  expect(Option.getOrThrow(copied).exclusions).toStrictEqual(expected);
});

/** @hime5 msch.test.workspace-manifests.tracks-everything-without-an-install */
const tracksEverythingWithoutAnInstall = Effect.gen(function* tracksEverythingWithoutAnInstall() {
  const root = yield* gitRepositoryWith(UNINSTALLED);
  const manifests = yield* workspaceManifests(root);

  expect(manifests).toStrictEqual(Option.none());
});

const plannedWith = (
  root: string,
  digest: string,
): Effect.Effect<
  Exit.Exit<Effect.Success<ReturnType<typeof plannedManifests>>>,
  never,
  Effect.Services<ReturnType<typeof plannedManifests>>
> =>
  plannedManifests(root).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { MSCH_WORKSPACE_MANIFESTS: digest } }),
    ),
    Effect.exit,
  );

/** @hime5 msch.test.workspace-manifests.refuses-other-manifests */
const refusesOtherManifests = Effect.gen(function* refusesOtherManifests() {
  const root = yield* gitRepositoryWith(REPOSITORY);
  const found = yield* workspaceManifests(root);
  const planned = Option.getOrThrow(found);
  const unchanged = yield* plannedWith(root, planned.digest);
  yield* editedKit(root, "A kit.", "The kit.");
  const changed = yield* plannedWith(root, planned.digest);

  expect(unchanged).toStrictEqual(Exit.succeed(Option.some(planned)));
  expect(Option.map(Exit.getCause(changed), Cause.pretty)).toStrictEqual(
    Option.some(expect.stringContaining("package.json of a workspace changed")),
  );
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the manifests of the workspaces", (it) => {
  it.effect("keep their key when only a version is raised", () => keepsTheKeyOfARaise);

  it.effect.each(OTHER_EDITS)("change their key with the %s", changesTheKeyAfter);

  it.effect(
    "leave a version tracked where the install holds a copy of the package with it",
    () => tracksTheVersionOfAnInstalledCopy,
  );

  it.effect("are all tracked before an install", () => tracksEverythingWithoutAnInstall);

  it.effect("fail a task that was planned for other manifests", () => refusesOtherManifests);
});
