import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, pipe } from "effect";
import type { Scope } from "effect";

import { dependencyRules } from "./tool.ts";

/** @hime5 msch.test.dependency-tool.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 msch.test.dependency-tool.repository */
const REPOSITORY: Files = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
  "libs/app/package.json": '{ "name": "app", "dependencies": { "effect": "4.1.2" } }\n',
  "libs/legacy/package.json": '{ "name": "legacy", "devDependencies": { "vitest": "4.1.0" } }\n',
};

/** @hime5 msch.test.dependency-tool.app-with-vitest */
const APP_WITH_VITEST: Files = {
  "libs/app/package.json": '{ "name": "app", "dependencies": { "vitest": "4.1.0" } }\n',
};

/** @hime5 msch.test.dependency-tool.banned */
const BANNED = '"Import tests from vite-plus/test": ["vitest", "@vitest/*"]';

/** @hime5 msch.test.dependency-tool.allowed */
const ALLOWED =
  '"Still on vitest": { workspaces: ["libs/legacy"], dependencies: ["vitest"], fields: ["devDependencies"] }';

const configOf = (rules: string): Files => ({
  "vite.config.ts": `export default { dependencyRules: { ${rules} } };\n`,
});

/** @hime5 msch.test.dependency-tool.with-exception */
const WITH_EXCEPTION = configOf(`banned: { ${BANNED} }, allowed: { ${ALLOWED} }`);

/** @hime5 msch.test.dependency-tool.without-exception */
const WITHOUT_EXCEPTION = configOf(`banned: { ${BANNED} }`);

const repositoryOf = (
  files: Files,
): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path | Scope.Scope> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependency-rules-" });
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1, discard: true },
    );
    return root;
  }).pipe(Effect.orDie);

const bannedManifests = Effect.fnUntraced(function* bannedManifests(files: Files) {
  const root = yield* repositoryOf({ ...REPOSITORY, ...files });
  const outcome = yield* checkTool(dependencyRules(), root);
  return pipe(
    outcome.findings,
    Arr.filter(({ rule }) => rule === "banned"),
    Arr.map(({ file }) => file),
  );
});

/** @hime5 msch.test.dependency-tool.passes */
const passes = Effect.gen(function* passes() {
  const manifests = yield* bannedManifests(WITH_EXCEPTION);
  deepStrictEqual(manifests, []);
});

/** @hime5 msch.test.dependency-tool.catches-app */
const catchesApp = Effect.gen(function* catchesApp() {
  const manifests = yield* bannedManifests({ ...WITH_EXCEPTION, ...APP_WITH_VITEST });
  deepStrictEqual(manifests, ["libs/app/package.json"]);
});

/** @hime5 msch.test.dependency-tool.catches-legacy */
const catchesLegacy = Effect.gen(function* catchesLegacy() {
  const manifests = yield* bannedManifests(WITHOUT_EXCEPTION);
  deepStrictEqual(manifests, ["libs/legacy/package.json"]);
});

/** @hime5 msch.test.dependency-tool.own-package */
const OWN_PACKAGE: Files = {
  "libs/own/package.json":
    '{ "name": "@r_masseater/own", "peerDependencies": { "vitest": "4.1.0" }, "version": "0.0.0" }\n',
  "libs/app/package.json":
    '{ "name": "app", "dependencies": { "@r_masseater/own": "workspace:*" }, "devDependencies": { "vitest": "4.1.0" } }\n',
};

/** @hime5 msch.test.dependency-tool.allows-own-peers */
const allowsOwnPeers = Effect.gen(function* allowsOwnPeers() {
  const manifests = yield* bannedManifests({ ...WITH_EXCEPTION, ...OWN_PACKAGE });
  deepStrictEqual(manifests, ["libs/own/package.json"]);
});

layer(fixtureLayer)("the dependencyRules key", (it) => {
  it.effect("passes when only the excepted workspace declares the banned package", () => passes);

  it.effect("reports another workspace that declares it", () => catchesApp);

  it.effect("reports the workspace when the exception is left out", () => catchesLegacy);

  it.effect(
    "lets a workspace install the peer that one of our own packages asks for",
    () => allowsOwnPeers,
  );
});
