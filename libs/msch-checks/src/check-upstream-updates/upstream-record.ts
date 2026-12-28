import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";
import semver from "semver";
import { isMap, isScalar, parseDocument } from "yaml";

import { SOURCE_GRAMMAR, describeSource, parseSource } from "./upstream-source.ts";
import type { UpstreamSource } from "./upstream-source.ts";

type Listed = Parameters<typeof scanText>[0][number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.upstream-record.rule */
const RULE: RuleName = "upstream-record";

/** @hime5 msch.upstream-record.upstream-field */
const UPSTREAM_FIELD = "upstream";

/** @hime5 msch.upstream-record.excluded */
const EXCLUDED = [":(exclude,attr:linguist-vendored)", ":(exclude,attr:linguist-generated)"];

/** @hime5 msch.upstream-record.first-index */
const FIRST_INDEX = 0;

/** @hime5 msch.upstream-record.line-offset */
const LINE_OFFSET = 1;

/** @hime5 msch.upstream-record.first-column */
const FIRST_COLUMN = 1;

/**
 * @hime5 msch.upstream-record.verdicts
 * @internal
 */
export const VERDICTS = ["adopted", "skipped", "changed"] as const;

/** @hime5 msch.upstream-record.entry */
const Entry = Schema.Struct({
  reviewed: Schema.String,
  verdict: Schema.Literals(VERDICTS),
  reason: Schema.String.check(Schema.isNonEmpty()),
});

/** @hime5 msch.upstream-record.manifest */
const Manifest = Schema.Struct({
  upstream: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(Manifest));

const decodeEntry = Schema.decodeUnknownOption(Entry);

/** @hime5 msch.upstream-record.reason */
const REASON =
  "A workspace that reimplements something records its upstream so that msch upstream can tell when the upstream moves on without a decision.";

/** @hime5 msch.upstream-record.verdict-choices */
const VERDICT_CHOICES = pipe(
  VERDICTS,
  Arr.map((verdict) => `"${verdict}"`),
  Arr.join(" | "),
);

/** @hime5 msch.upstream-record.shape */
const SHAPE = `Write \`"<source>": { "reviewed": "<version>", "verdict": ${VERDICT_CHOICES}, "reason": "<why>" }\``;

/**
 * @hime5 msch.upstream-updates.record
 * @internal
 */
export interface UpstreamRecord {
  readonly file: string;
  readonly line: number;
  readonly key: string;
  readonly source: UpstreamSource;
  readonly reviewed: string;
}

/**
 * @hime5 msch.upstream-record.upstream-records
 * @internal
 */
export interface UpstreamRecords {
  readonly records: readonly UpstreamRecord[];
  readonly problems: readonly Problem[];
}

/** @hime5 msch.upstream-record.found */
interface Found {
  readonly record: Option.Option<UpstreamRecord>;
  readonly problem: Option.Option<Problem>;
}

/** @hime5 msch.upstream-record.place */
interface Place {
  readonly file: string;
  readonly source: string;
  readonly key: string;
}

const keyStartOf = (pair: { readonly key: unknown }): Option.Option<number> =>
  pipe(
    Option.liftPredicate(pair.key, isScalar),
    Option.flatMap(({ range }) => Option.fromNullishOr(range)),
    Option.flatMap(Arr.head),
  );

const findInMap = (value: unknown, key: string): Option.Option<number> => {
  if (!isMap(value)) {
    return Option.none();
  }
  return pipe(
    value.items,
    Arr.findFirst(({ key: entryKey }) => isScalar(entryKey) && entryKey.value === key),
    Option.flatMap(keyStartOf),
  );
};

const lineOf = ({ source, key }: Place): number => {
  const { contents } = parseDocument(source);
  if (!isMap(contents)) {
    return LINE_OFFSET;
  }
  const upstreamPair = Arr.findFirst(
    contents.items,
    ({ key: entryKey }) => isScalar(entryKey) && entryKey.value === UPSTREAM_FIELD,
  );
  const offset = pipe(
    upstreamPair,
    Option.flatMap(({ value }) => findInMap(value, key)),
    Option.orElse(() => pipe(upstreamPair, Option.flatMap(keyStartOf))),
    Option.getOrElse(() => FIRST_INDEX),
  );
  return positionOf(source)(offset).line;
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
export const upstreamRecords = Effect.fn(function* upstreamRecords(root: string) {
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
