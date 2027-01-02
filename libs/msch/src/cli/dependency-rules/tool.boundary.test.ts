import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { checkTool } from "@r_masseater/vpa/run";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";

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

const configOf = (rules: string): Files => ({
  "vite.config.ts": `export default { dependencyRules: { ${rules} } };\n`,
});

/** @hime5 msch.test.dependency-tool.bans-vitest */
const BANS_VITEST = configOf(`banned: { ${BANNED} }`);

const repositoryOf = Effect.fn(function* repositoryOf(files: Files) {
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
}, Effect.orDie);

const bannedManifests = Effect.fnUntraced(function* bannedManifests(files: Files) {
  const root = yield* repositoryOf({ ...REPOSITORY, ...files });
  const outcome = yield* checkTool(dependencyRules(), root);
  return pipe(
    outcome.findings,
    Arr.filter(({ rule }) => rule === "banned"),
    Arr.map(({ file }) => file),
  );
});

/** @hime5 msch.test.dependency-tool.catches-app */
const catchesApp = Effect.gen(function* catchesApp() {
  const manifests = yield* bannedManifests({ ...BANS_VITEST, ...APP_WITH_VITEST });
  deepStrictEqual(manifests, ["libs/app/package.json", "libs/legacy/package.json"]);
});

/** @hime5 msch.test.dependency-tool.catches-legacy */
const catchesLegacy = Effect.gen(function* catchesLegacy() {
  const manifests = yield* bannedManifests(BANS_VITEST);
  deepStrictEqual(manifests, ["libs/legacy/package.json"]);
});

/** @hime5 msch.test.dependency-tool.allows-vitest */
const ALLOWS_VITEST = configOf(
  `banned: { ${BANNED} }, allowed: { "Still on vitest": { workspaces: ["libs/legacy"], dependencies: ["vitest"] } }`,
);

/** @hime5 msch.test.dependency-tool.refuses-allowances */
const refusesAllowances = Effect.gen(function* refusesAllowances() {
  const failure = yield* Effect.flip(bannedManifests(ALLOWS_VITEST));
  deepStrictEqual(Str.includes("allowed")(String(failure)), true);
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
  const manifests = yield* bannedManifests({ ...BANS_VITEST, ...OWN_PACKAGE });
  deepStrictEqual(manifests, ["libs/legacy/package.json", "libs/own/package.json"]);
});

layer(fixtureLayer)("the dependencyRules key", (it) => {
  it.effect("reports the workspace that declares a banned package", () => catchesLegacy);

  it.effect("reports every workspace that declares it", () => catchesApp);

  it.effect("refuses a setting that allows a banned package", () => refusesAllowances);

  it.effect(
    "lets a workspace install the peer that one of our own packages asks for",
    () => allowsOwnPeers,
  );
});
