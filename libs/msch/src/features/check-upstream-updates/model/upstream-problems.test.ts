import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkUpstreamRecords } from "./upstream-problems.ts";

const recordOf = (fields: string): string => `{ ${fields} }`;

/** @hime5 msch.test.upstream-problems.fields Fields of a valid review record. */
const FIELDS = '"reviewed": "1.7.12", "verdict": "adopted", "reason": "Fixtures come from it."';

/** @hime5 msch.test.upstream-problems.record A valid review record. */
const RECORD = recordOf(FIELDS);

const manifest = (entries: readonly string[]): string =>
  Arr.join(
    ["{", '  "name": "x",', '  "upstream": {', Arr.join(entries, ",\n"), "  }", "}", ""],
    "\n",
  );

const entry = (key: string, value: string): string => `    "${key}": ${value}`;

/** @hime5 msch.test.upstream-problems.ok Manifest whose upstream records are all valid. */
const OK = manifest([
  entry("github:rhysd/actionlint", RECORD),
  entry("npm:@feature-sliced/steiger-plugin", RECORD),
  entry("crate:zizmor", RECORD),
]);

/** @hime5 msch.test.upstream-problems.future-version Review record whose version is written in another form than the upstream's. */
const FUTURE_VERSION = recordOf(
  '"reviewed": "v0.42.2", "verdict": "adopted", "reason": "Fixtures."',
);

/** @hime5 msch.test.upstream-problems.unknown-verdict Review record with a verdict msch does not know. */
const UNKNOWN_VERDICT = recordOf(
  '"reviewed": "2.0.0", "verdict": "ignored", "reason": "Fixtures."',
);

/** @hime5 msch.test.upstream-problems.no-reason Review record without a reason. */
const NO_REASON = recordOf('"reviewed": "0.10.0", "verdict": "skipped", "reason": ""');

/** @hime5 msch.test.upstream-problems.bad Manifest whose upstream records each break a rule. */
const BAD = manifest([
  entry("https://example.com/tool", RECORD),
  entry("npm:markdownlint", FUTURE_VERSION),
  entry("github:betterleaks/betterleaks", UNKNOWN_VERDICT),
  entry("npm:steiger", NO_REASON),
]);

/** @hime5 msch.test.upstream-problems.flags-records-that-cannot-be-looked-up Expects a finding for each broken upstream record and none for valid ones. */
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
