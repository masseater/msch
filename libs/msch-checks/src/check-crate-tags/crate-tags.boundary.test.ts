import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkCrateTags } from "./crate-tags.ts";

/** @hime5 msch.test.crate-tags.named-words */
const NAMED_WORDS = 4;

const crateAt = (table: string, tag: string): string =>
  `[package]\nname = "rules"\n\n[${table}]\nserde = "1"\nvpa-lintframe = { git = "https://github.com/masseater/vpa", tag = "${tag}" }\n`;

const catalogOf = (version: string): string =>
  `packages:\n  - libs/*\ncatalog:\n  "@r_masseater/vpa": 0.9.0\n  "@r_masseater/vpa-lintframe": ${version}\n`;

const findingsFor = Effect.fn(function* findingsFor(contents: Readonly<Record<string, string>>) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({ "package.json": '{ "name": "root" }\n', ...contents });
  const problems = yield* checkCrateTags(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      ({ file, line, rule, message }) =>
        `${rule} ${files.relative(root, file)}:${String(line)} ${Arr.join(Arr.take(Str.split(message, " "), NAMED_WORDS), " ")}`,
    ),
  );
});

/** @hime5 msch.test.crate-tags.reports-both-directions */
const reportsBothDirections = Effect.gen(function* reportsBothDirections() {
  const olderCrate = yield* findingsFor({
    "pnpm-workspace.yaml": catalogOf("0.11.1"),
    "libs/a/Cargo.toml": crateAt("dependencies", "vpa-lintframe-v0.11.0"),
    "libs/b/Cargo.toml": crateAt("target.'cfg(unix)'.dev-dependencies", "vpa-lintframe-v0.11.0"),
    "libs/c/Cargo.toml":
      '[dependencies]\nlint_alias = { package = "vpa-lintframe", git = "https://github.com/masseater/vpa", tag = "vpa-lintframe-v0.11.0" }\n',
    "Cargo.toml":
      '[workspace.dependencies.vpa-lintframe]\ngit = "https://github.com/masseater/vpa"\ntag = "vpa-lintframe-v0.11.0"\n\n[patch.crates-io.vpa-lintframe]\ngit = "https://github.com/masseater/vpa"\ntag = "vpa-lintframe-v0.11.0"\n',
  });
  const olderPackage = yield* findingsFor({
    "pnpm-workspace.yaml": catalogOf("0.11.0"),
    "libs/a/Cargo.toml": crateAt("dependencies", "vpa-lintframe-v0.11.1"),
  });

  expect([olderCrate, olderPackage]).toStrictEqual([
    [
      "crate-tag-version Cargo.toml:3 `vpa-lintframe-v0.11.0` and `@r_masseater/vpa-lintframe` 0.11.1",
      "crate-tag-version Cargo.toml:7 `vpa-lintframe-v0.11.0` and `@r_masseater/vpa-lintframe` 0.11.1",
      "crate-tag-version libs/a/Cargo.toml:6 `vpa-lintframe-v0.11.0` and `@r_masseater/vpa-lintframe` 0.11.1",
      "crate-tag-version libs/b/Cargo.toml:6 `vpa-lintframe-v0.11.0` and `@r_masseater/vpa-lintframe` 0.11.1",
      "crate-tag-version libs/c/Cargo.toml:2 `vpa-lintframe-v0.11.0` and `@r_masseater/vpa-lintframe` 0.11.1",
    ],
    [
      "crate-tag-version libs/a/Cargo.toml:6 `vpa-lintframe-v0.11.1` and `@r_masseater/vpa-lintframe` 0.11.0",
    ],
  ]);
});

/** @hime5 msch.test.crate-tags.accepts-the-pair */
const acceptsThePair = Effect.gen(function* acceptsThePair() {
  const pair = yield* findingsFor({
    "pnpm-workspace.yaml": catalogOf("0.11.1"),
    "libs/a/Cargo.toml": crateAt("dependencies", "vpa-lintframe-v0.11.1"),
  });
  const otherCrates = yield* findingsFor({
    "pnpm-workspace.yaml": `${catalogOf("0.11.1")}  kit: 2.0.0\n`,
    "libs/a/Cargo.toml":
      '[dependencies]\nkit = { git = "https://github.com/acme/kit", tag = "kit-v1.0.0" }\nplain = { git = "https://github.com/acme/plain", tag = "v1.0.0" }\n\n[package.metadata]\ntag = "vpa-lintframe-v0.1.0"\n\n[package.metadata.dependencies.vpa-lintframe]\ntag = "vpa-lintframe-v0.1.0"\n',
  });
  const withoutNpm = yield* findingsFor({
    "libs/a/Cargo.toml": crateAt("dependencies", "vpa-lintframe-v0.11.1"),
  });

  expect([pair, otherCrates, withoutNpm]).toStrictEqual([[], [], []]);
});

layer(fixtureLayer)("the tag of a crate that is also an npm package", (it) => {
  it.effect(
    "is reported when the catalog holds another version, whichever side is older",
    () => reportsBothDirections,
  );

  it.effect(
    "is accepted with the same version, for other crates and without the npm package",
    () => acceptsThePair,
  );
});
