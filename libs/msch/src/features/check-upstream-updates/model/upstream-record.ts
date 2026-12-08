import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import semver from "semver";

import { scanText } from "#/shared/lib/scanned-files.ts";
import type { Listed } from "#/shared/lib/scanned-files.ts";

import { SOURCE_GRAMMAR, describeSource, parseSource } from "./upstream-source.ts";
import type { UpstreamSource } from "./upstream-source.ts";

/** @hime5 msch.upstream-record.rule Rule name that problems with upstream records are reported under. */
const RULE: RuleName = "upstream-record";

/** @hime5 msch.upstream-record.excluded Git pathspecs that leave vendored and generated files out of the package.json search. */
const EXCLUDED = [":(exclude,attr:linguist-vendored)", ":(exclude,attr:linguist-generated)"];

/** @hime5 msch.upstream-record.first-index Index used when the upstream section or key cannot be found, pointing at the top of the file. */
const FIRST_INDEX = 0;

/** @hime5 msch.upstream-record.line-offset Difference between a zero-based line index and the one-based line number of a report. */
const LINE_OFFSET = 1;

/** @hime5 msch.upstream-record.first-column Column that upstream record problems point at, since they concern a whole line. */
const FIRST_COLUMN = 1;

/** @hime5 msch.upstream-record.verdicts Decisions that can be recorded about the last reviewed upstream version: taken in, deliberately not taken, or done differently. @internal */
export const VERDICTS = ["adopted", "skipped", "changed"] as const;

const Entry = Schema.Struct({
  reviewed: Schema.String,
  verdict: Schema.Literals(VERDICTS),
  reason: Schema.String.check(Schema.isNonEmpty()),
});

const Manifest = Schema.Struct({
  upstream: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(Manifest));

const decodeEntry = Schema.decodeUnknownOption(Entry);

/** @hime5 msch.upstream-record.reason Explanation added to problem messages of why a workspace records its upstream. */
const REASON =
  "A workspace that reimplements something records its upstream so that msch upstream can tell when the upstream moves on without a decision.";

/** @hime5 msch.upstream-record.verdict-choices Allowed verdicts written as quoted alternatives for the message that shows the expected record. */
const VERDICT_CHOICES = pipe(
  VERDICTS,
  Arr.map((verdict) => `"${verdict}"`),
  Arr.join(" | "),
);

/** @hime5 msch.upstream-record.shape Instruction showing how a complete upstream record is written. */
const SHAPE = `Write \`"<source>": { "reviewed": "<version>", "verdict": ${VERDICT_CHOICES}, "reason": "<why>" }\``;

/** @internal */
export interface UpstreamRecord {
  readonly file: string;
  readonly line: number;
  readonly key: string;
  readonly source: UpstreamSource;
  readonly reviewed: string;
}

/** @internal */
export interface UpstreamRecords {
  readonly records: readonly UpstreamRecord[];
  readonly problems: readonly Problem[];
}

interface Found {
  readonly record: Option.Option<UpstreamRecord>;
  readonly problem: Option.Option<Problem>;
}

interface Place {
  readonly file: string;
  readonly source: string;
  readonly key: string;
}

const lineOf = ({ source, key }: Place): number => {
  const lines = Str.split("\n")(source);
  const section = pipe(
    lines,
    Arr.findFirstIndex(Str.includes('"upstream"')),
    Option.getOrElse(() => FIRST_INDEX),
  );
  const offset = pipe(
    lines,
    Arr.drop(section),
    Arr.findFirstIndex(Str.includes(`"${key}"`)),
    Option.getOrElse(() => FIRST_INDEX),
  );
  return section + offset + LINE_OFFSET;
};

const problemOf = (place: Place, message: string): Found => ({
  record: Option.none(),
  problem: Option.some({
    file: place.file,
    line: lineOf(place),
    column: FIRST_COLUMN,
    rule: RULE,
    message,
  }),
});

const foundFrom = (place: Place, value: unknown): Found => {
  const upstream = parseSource(place.key);
  if (Option.isNone(upstream)) {
    return problemOf(
      place,
      `The upstream \`${place.key}\` is not a source msch upstream can look up. ${REASON} Write ${SOURCE_GRAMMAR}.`,
    );
  }
  const entry = decodeEntry(value);
  if (Option.isNone(entry)) {
    return problemOf(
      place,
      `The record of the upstream \`${describeSource(upstream.value)}\` is incomplete. ${REASON} ${SHAPE}.`,
    );
  }
  if (semver.valid(entry.value.reviewed) !== entry.value.reviewed) {
    return problemOf(
      place,
      `\`reviewed\` of the upstream \`${place.key}\` is \`${entry.value.reviewed}\`, which is not a plain version such as \`1.7.12\`. Write the last upstream version whose changes were decided on, without a \`v\`.`,
    );
  }
  return {
    record: Option.some({
      file: place.file,
      line: lineOf(place),
      key: place.key,
      source: upstream.value,
      reviewed: entry.value.reviewed,
    }),
    problem: Option.none(),
  };
};

const foundIn = (file: string, source: string): readonly Found[] =>
  pipe(
    decodeManifest(source),
    Option.flatMap(({ upstream }) => Option.fromUndefinedOr(upstream)),
    Option.map(Rec.toEntries),
    Option.getOrElse((): readonly (readonly [string, unknown])[] => []),
    Arr.map(([key, value]) => foundFrom({ file, source, key }, value)),
  );

/** @internal */
export const upstreamRecords = Effect.fn("upstreamRecords")(function* upstreamRecords(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* files.matchingFiles(root, [`:(glob)**/${PACKAGE_JSON_FILE}`, ...EXCLUDED]);
  const all = yield* scanText(
    pipe(
      names,
      Arr.map((name): Listed => ({ name, file: files.join(root, name) })),
    ),
    ({ file }, source) => foundIn(file, source),
  );
  const upstreams: UpstreamRecords = {
    records: pipe(
      all,
      Arr.flatMap(({ record }) => Option.toArray(record)),
    ),
    problems: pipe(
      all,
      Arr.flatMap(({ problem }) => Option.toArray(problem)),
    ),
  };
  return upstreams;
});
