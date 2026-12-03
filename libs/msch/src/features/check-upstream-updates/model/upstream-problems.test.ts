import { layer } from "@effect/vitest";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { sortProblems } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";
import { fixtureLayer, gitRepositoryWith } from "#/shared/lib/repository.test.support.ts";

import { checkUpstreamRecords } from "./upstream-problems.ts";

const recordOf = (fields: string): string => `{ ${fields} }`;
const FIELDS = '"reviewed": "1.7.12", "verdict": "adopted", "reason": "Fixtures come from it."';
const RECORD = recordOf(FIELDS);

const manifest = (entries: readonly string[]): string =>
  Arr.join(
    ["{", '  "name": "x",', '  "upstream": {', Arr.join(entries, ",\n"), "  }", "}", ""],
    "\n",
  );

const entry = (key: string, value: string): string => `    "${key}": ${value}`;

const OK = manifest([
  entry("github:rhysd/actionlint", RECORD),
  entry("npm:@feature-sliced/steiger-plugin", RECORD),
  entry("crate:zizmor", RECORD),
]);

const FUTURE_VERSION = recordOf(
  '"reviewed": "v0.42.2", "verdict": "adopted", "reason": "Fixtures."',
);
const UNKNOWN_VERDICT = recordOf(
  '"reviewed": "2.0.0", "verdict": "ignored", "reason": "Fixtures."',
);
const NO_REASON = recordOf('"reviewed": "0.10.0", "verdict": "skipped", "reason": ""');

const BAD = manifest([
  entry("https://example.com/tool", RECORD),
  entry("npm:markdownlint", FUTURE_VERSION),
  entry("github:betterleaks/betterleaks", UNKNOWN_VERDICT),
  entry("npm:steiger", NO_REASON),
]);

const flagsRecordsThatCannotBeLookedUp = Effect.gen(function* flagsRecordsThatCannotBeLookedUp() {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "libs/ok/package.json": OK,
    "libs/bad/package.json": BAD,
    "libs/none/package.json": '{ "name": "none" }\n',
  });
  const problems = yield* checkUpstreamRecords(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(({ file, line, rule }) => `${files.relative(root, file)}:${String(line)} ${rule}`),
    ),
  ).toStrictEqual([
    "libs/bad/package.json:4 upstream-record",
    "libs/bad/package.json:5 upstream-record",
    "libs/bad/package.json:6 upstream-record",
    "libs/bad/package.json:7 upstream-record",
  ]);
});

layer(fixtureLayer)("every upstream record can be looked up", (it) => {
  it.effect(
    "flags a record that msch upstream cannot read",
    () => flagsRecordsThatCannotBeLookedUp,
  );
});
