import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import type { CargoInputs } from "./optional-tasks.ts";
import { configOf } from "./repository-config.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";

/** @hime5 msch.test.unused-proper-nouns.no-compat */
const NO_COMPAT = { workspaces: [], inCi: false };

/** @hime5 msch.test.unused-proper-nouns.no-cargo */
const NO_CARGO = Option.none<CargoInputs>();

/** @hime5 msch.test.unused-proper-nouns.workspace */
const WORKSPACE = {
  lint: {
    overrides: [],
    oracles: [],
    shadcnUi: [],
    publicEntries: [],
    deployEntries: [],
    siteEntries: [],
    launchedEntries: [],
    alchemyRuntimeClasses: [],
    mods: [],
  },
  members: [],
  plugins: [],
  crates: [],
  ignoredDirectories: [],
  testProjects: [],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  fallow: [],
};

/** @hime5 msch.test.unused-proper-nouns.quoted */
const QUOTED = 1;

/** @hime5 msch.test.unused-proper-nouns.source */
const SOURCE = 'allow: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"]';

/** @hime5 msch.test.unused-proper-nouns.finds-unused */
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
    treeShaking: [],
    workflows: true,
    workspace: WORKSPACE,
    given: {
      textlint: {
        filters: { allowlist: { allow: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"] } },
        sources: [{ files: ["src/**/*.ts"], plugins: {} }],
      },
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
