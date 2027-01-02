import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkTreeShaking } from "./tree-shaking.ts";

/** @hime5 msch.test.optional-peers.pack-entries */
const PACK_ENTRIES = '{ index: "src/index.ts", extra: "src/extra.ts" }';

/** @hime5 msch.test.optional-peers.exports */
const EXPORTS = '"exports": { ".": "./src/index.ts", "./extra": "./src/extra.ts" }';

/** @hime5 msch.test.optional-peers.dependencies */
const DEPENDENCIES = '"dependencies": { "dep-one": "1.0.0", "dep-two": "1.0.0" }';

const config = (entry: string, extra = ""): string =>
  `export default { presets: { "published-library": { installSize: "1 MB" } }, pack: { entry: ${entry}${extra} } };\n`;

const manifest = (fields: readonly string[]): string => {
  const lines = ['"name": "pkg"', '"private": false', ...fields];
  return `{\n  ${Arr.join(lines, ",\n  ")}\n}\n`;
};

/** @hime5 msch.test.optional-peers.sources */
const sources = {
  "libs/pkg/src/index.ts":
    'export { first } from "./first.ts";\nexport { second } from "./second.ts";\n',
  "libs/pkg/src/first.ts":
    'import { one } from "dep-one";\nexport const first = (): number => one();\n',
  "libs/pkg/src/second.ts":
    'import { two } from "dep-two";\nexport const second: number = two();\n',
  "libs/pkg/src/extra.ts":
    'import { extra } from "dep-extra";\nexport { first } from "./first.ts";\nexport { second } from "./second.ts";\nexport const used = (): number => extra();\n',
  "libs/pkg/src/cli.ts": 'import { run } from "dep-cli";\nrun();\n',
};

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    ".gitignore": "node_modules\n",
    "libs/pkg/vite.config.ts": config(PACK_ENTRIES),
    ...sources,
    ...files,
  });
  const problems = yield* checkTreeShaking(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)} ${problem.rule} ${problem.message}`,
    ),
  );
});

/** @hime5 msch.test.optional-peers.flags-optional-peer-of-bin */
const flagsOptionalPeerOfBin = Effect.gen(function* flagsOptionalPeerOfBin() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest([
      '"sideEffects": false',
      EXPORTS,
      '"bin": { "pkg": "./src/cli.ts" }',
      DEPENDENCIES,
      '"peerDependencies": { "dep-extra": "1.0.0", "dep-cli": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true }, "dep-cli": { "optional": true } }',
    ]),
  });

  expect(findings).toStrictEqual([
    "libs/pkg/package.json:9 required-peer dep-cli is an optional peer, but `bin pkg` import it at startup, so installing the package without it breaks them. Make it a required peer by removing it from peerDependenciesMeta when every project that installs this package already has it, or move it to dependencies, which count toward the installSize of the published-library preset.",
  ]);
});

/** @hime5 msch.test.optional-peers.passes-optional-peer-that-bin-loads-later */
const passesOptionalPeerThatBinLoadsLater = Effect.gen(
  function* passesOptionalPeerThatBinLoadsLater() {
    const findings = yield* findingsFor({
      "libs/pkg/src/cli.ts":
        'const config = async (): Promise<unknown> => import("dep-cli");\nexport { config };\n',
      "libs/pkg/package.json": manifest([
        '"sideEffects": false',
        EXPORTS,
        '"bin": { "pkg": "./src/cli.ts" }',
        DEPENDENCIES,
        '"peerDependencies": { "dep-extra": "1.0.0", "dep-cli": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true }, "dep-cli": { "optional": true } }',
      ]),
    });

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 msch.test.optional-peers.flags-stack-optional-peer-of-bin */
const flagsStackOptionalPeerOfBin = Effect.gen(function* flagsStackOptionalPeerOfBin() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest([
      '"sideEffects": false',
      EXPORTS,
      '"bin": { "pkg": "./src/cli.ts" }',
      DEPENDENCIES,
      '"devDependencies": { "dep-cli": "catalog:stack" }',
      '"peerDependencies": { "dep-extra": "1.0.0", "dep-cli": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true }, "dep-cli": { "optional": true } }',
    ]),
  });

  expect(findings).toStrictEqual([
    "libs/pkg/package.json:10 required-peer dep-cli is an optional peer, but `bin pkg` import it at startup, so installing the package without it breaks them. Make it a required peer by removing it from peerDependenciesMeta; it comes from the stack catalog, so every project that installs this package already has it.",
  ]);
});

/** @hime5 msch.test.optional-peers.flags-optional-peer-of-bundled-dev-dependency */
const flagsOptionalPeerOfBundledDevDependency = Effect.gen(
  function* flagsOptionalPeerOfBundledDevDependency() {
    const findings = yield* findingsFor({
      "libs/pkg/src/cli.ts": 'import { run } from "runner";\nrun();\n',
      "libs/pkg/node_modules/runner/package.json":
        '{ "name": "runner", "exports": "./index.ts" }\n',
      "libs/pkg/node_modules/runner/index.ts":
        'import { platform } from "dep-cli";\nexport const run = (): number => platform();\n',
      "libs/pkg/package.json": manifest([
        '"sideEffects": false',
        EXPORTS,
        '"bin": { "pkg": "./src/cli.ts" }',
        DEPENDENCIES,
        '"devDependencies": { "runner": "1.0.0" }',
        '"peerDependencies": { "dep-extra": "1.0.0", "dep-cli": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true }, "dep-cli": { "optional": true } }',
      ]),
    });

    expect(findings).toStrictEqual([
      "libs/pkg/package.json:10 required-peer dep-cli is an optional peer, but `bin pkg` import it at startup, so installing the package without it breaks them. Make it a required peer by removing it from peerDependenciesMeta when every project that installs this package already has it, or move it to dependencies, which count toward the installSize of the published-library preset.",
    ]);
  },
);

/** @hime5 msch.test.optional-peers.flags-optional-peer-of-every-entry */
const flagsOptionalPeerOfEveryEntry = Effect.gen(function* flagsOptionalPeerOfEveryEntry() {
  const findings = yield* findingsFor({
    "libs/pkg/package.json": manifest([
      '"sideEffects": false',
      EXPORTS,
      '"dependencies": { "dep-two": "1.0.0" }',
      '"peerDependencies": { "dep-extra": "1.0.0", "dep-one": "1.0.0" },\n  "peerDependenciesMeta": { "dep-extra": { "optional": true }, "dep-one": { "optional": true } }',
    ]),
  });

  expect(findings).toStrictEqual([
    "libs/pkg/package.json:8 required-peer dep-one is an optional peer, but `.`, `./extra` import it at startup, so installing the package without it breaks them. Make it a required peer by removing it from peerDependenciesMeta when every project that installs this package already has it, or move it to dependencies, which count toward the installSize of the published-library preset.",
  ]);
});

layer(fixtureLayer)("peers of published packages", (it) => {
  it.effect("flags an optional peer that a bin imports", () => flagsOptionalPeerOfBin);

  it.effect(
    "passes an optional peer that a bin imports only when it needs it",
    () => passesOptionalPeerThatBinLoadsLater,
  );

  it.effect(
    "tells a stack catalog optional peer that a bin imports to become a required peer",
    () => flagsStackOptionalPeerOfBin,
  );

  it.effect(
    "flags an optional peer that a bundled dev dependency of a bin imports",
    () => flagsOptionalPeerOfBundledDevDependency,
  );

  it.effect(
    "flags an optional peer that every library entry imports",
    () => flagsOptionalPeerOfEveryEntry,
  );
});
