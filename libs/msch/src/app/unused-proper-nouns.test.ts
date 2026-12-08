import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { configOf } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";

/** @hime5 msch.test.unused-proper-nouns.no-compat No workspace to check for publish compatibility, outside CI. */
const NO_COMPAT = { workspaces: [], inCi: false };

/** @hime5 msch.test.unused-proper-nouns.no-cargo Config input for a repository without a Rust workspace. */
const NO_CARGO = Option.none<CargoInputs>();

/** @hime5 msch.test.unused-proper-nouns.workspace Empty workspace inputs, so the case checks only the textlint proper nouns. */
const WORKSPACE = {
  lint: { overrides: [], shadcnUi: [], publicEntries: [], deployEntries: [], siteEntries: [] },
  members: [],
  plugins: [],
  kinds: {},
  ignoredDirectories: [],
  testProjects: [],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
};

/** @hime5 msch.test.unused-proper-nouns.quoted Index of the quoted proper noun after splitting a finding message on double quotes. */
const QUOTED = 1;

/** @hime5 msch.test.unused-proper-nouns.source Config source text that declares the proper nouns, so findings can point at their position. */
const SOURCE = 'properNouns: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"]';

/** @hime5 msch.test.unused-proper-nouns.finds-unused Checks that a proper noun found in no checked text is reported while nouns used in checked files or in ignored text are not. */
const findsUnused = Effect.gen(function* findsUnused() {
  const root = yield* gitRepositoryWith({
    "docs/law.md": "個人情報保護法の話。\n",
    "AGENTS.md": "国立情報学研究所\n",
    "src/song.ts": 'export const title = "超かぐや姫!";\n',
  });
  const config = configOf({
    cargo: NO_CARGO,
    units: [],
    compat: NO_COMPAT,
    workspace: WORKSPACE,
    textlint: {
      properNouns: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"],
      sources: [{ files: ["src/**/*.ts"], plugins: {} }],
    },
  });
  const problems = yield* unusedProperNouns({
    root,
    file: "vite.config.ts",
    source: SOURCE,
    config,
  });

  expect(
    pipe(
      problems,
      Arr.map(({ rule, message }) => {
        const noun = pipe(
          message,
          Str.split('"'),
          Arr.get(QUOTED),
          Option.getOrElse(() => ""),
        );
        return `${rule} ${noun}`;
      }),
    ),
  ).toStrictEqual(["unused-proper-noun 国立情報学研究所"]);
});

layer(fixtureLayer)("unusedProperNouns", (it) => {
  it.effect(
    "finds a proper noun that no checked text contains, and skips text the checks ignore",
    () => findsUnused,
  );
});
