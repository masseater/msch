import { baseName } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Equal, Option, Record as Rec, Schema, pipe } from "effect";

import { programOf } from "#/workspace/index.ts";

import type { LogEntry } from "./change-log.ts";
import { ROOT } from "./release-package.ts";
import { shippedConfig } from "./shipped-config.ts";

/** @hime5 msch.unshipped-edits.read-concurrency */
const READ_CONCURRENCY = 4;

/** @hime5 msch.unshipped-edits.unshipped-field */
const UNSHIPPED_FIELD = "bugs";

/** @hime5 msch.unshipped-edits.range */
interface Range {
  readonly since: string;
  readonly head: string;
}

const decodeManifest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

const configPart = (file: string, text: string): Effect.Effect<Option.Option<unknown>> =>
  programOf(file, text).pipe(
    Effect.option,
    Effect.map((program) => pipe(program, Option.flatMap(shippedConfig))),
  );

const manifestPart = (_file: string, text: string): Effect.Effect<Option.Option<unknown>> =>
  Effect.sync(() => {
    const manifest = decodeManifest(text);
    return pipe(manifest, Option.map(Rec.remove(UNSHIPPED_FIELD)));
  });

/** @hime5 msch.unshipped-edits.shipped-parts */
const SHIPPED_PARTS: ReadonlyMap<string, typeof configPart> = new Map([
  ["vite.config.ts", configPart],
  ["package.json", manifestPart],
]);

const partReader = (file: string): Option.Option<typeof configPart> =>
  Option.fromUndefinedOr(SHIPPED_PARTS.get(baseName(file)));

const shippedPartAt = Effect.fn(function* shippedPartAt(
  file: string,
  revision: string,
  root: string,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readAtRevision(root, revision, file);
  const found = Option.all([partReader(file), text]);
  if (Option.isNone(found)) {
    return Option.none<unknown>();
  }
  const [read, source] = found.value;
  return yield* read(file, source);
});

const isUnshipped = Effect.fn(function* isUnshipped(file: string, range: Range, root: string) {
  const before = yield* shippedPartAt(file, range.since, root);
  const after = yield* shippedPartAt(file, range.head, root);
  return Option.isSome(before) && Equal.equals(before, after);
});

/** @internal */
export const withoutUnshippedEdits = Effect.fn(function* withoutUnshippedEdits(
  entries: readonly LogEntry[],
  range: Range,
  root: string = ROOT,
) {
  const compared = pipe(
    entries,
    Arr.flatMap(({ files }) => files),
    Arr.filter((file) => Option.isSome(partReader(file))),
    Arr.dedupe,
  );
  const unshipped = yield* Effect.filter(compared, (file) => isUnshipped(file, range, root), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    entries,
    Arr.map(({ message, files }): LogEntry => ({
      message,
      files: Arr.difference(files, unshipped),
    })),
  );
});
