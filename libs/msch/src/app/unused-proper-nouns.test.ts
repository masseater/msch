import { layer } from "@effect/vitest";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { configOf } from "./repository-config.ts";
import type { CargoInputs } from "./repository-tasks.ts";
import { unusedProperNouns } from "./unused-proper-nouns.ts";

const NO_CARGO = Option.none<CargoInputs>();

const WORKSPACE = {
  lint: { overrides: [], shadcnUi: [], publicEntries: [], deployEntries: [], siteEntries: [] },
  members: [],
  plugins: [],
  ignoredDirectories: [],
  testProjects: [],
  tasks: { verify: [], test: [], native: [] },
  devDependencies: {},
  dependencies: {},
  indexSkill: Option.none(),
  articles: [],
  fallow: [],
};

const QUOTED = 1;

const SOURCE = 'properNouns: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"]';

const findsUnused = Effect.gen(function* findsUnused() {
  const root = yield* gitRepositoryWith({
    "docs/law.md": "個人情報保護法の話。\n",
    "AGENTS.md": "国立情報学研究所\n",
    "src/song.ts": 'export const title = "超かぐや姫!";\n',
  });
  const config = configOf({
    cargo: NO_CARGO,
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
