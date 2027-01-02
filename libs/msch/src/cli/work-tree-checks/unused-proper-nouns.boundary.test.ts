import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { TEXTLINT } from "#/repository-text/index.ts";

import { unusedProperNouns } from "./unused-proper-nouns.ts";

/** @hime5 msch.test.unused-proper-nouns.quoted */
const QUOTED = 1;

/** @hime5 msch.test.unused-proper-nouns.source */
const SOURCE = 'allow: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"]';

/** @hime5 msch.test.unused-proper-nouns.filters */
const FILTERS = {
  allowlist: { allow: ["超かぐや姫!", "個人情報保護法", "国立情報学研究所"] },
};

/** @hime5 msch.test.unused-proper-nouns.finds-unused */
const findsUnused = Effect.gen(function* findsUnused() {
  const root = yield* gitRepositoryWith({
    "docs/law.md": "個人情報保護法の話。\n",
    "AGENTS.md": "国立情報学研究所\n",
    "src/song.ts": 'export const title = "超かぐや姫!";\n',
  });
  const config = {
    textlint: {
      ignores: [...(TEXTLINT.ignores ?? []), "src/**/*.ts"],
      filters: FILTERS,
      sources: [{ files: ["src/**/*.ts"], plugins: {}, filters: FILTERS }],
    },
  };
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
