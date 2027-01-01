import { implementationFingerprint } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { cachedResults, recordedInputs } from "@r_masseater/repo-kit/results";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { Schema } from "effect";

import type { scanText } from "#/scanned-files/index.ts";

type Listed = Parameters<typeof scanText>[0][number];

type ResultStore<Found> = Parameters<typeof cachedResults<readonly Found[]>>[0];
type Computed<Found> = Effect.Success<
  ReturnType<Parameters<ReturnType<typeof cachedResults<readonly Found[]>>>[1]>
>;

/** @hime5 msch.file-results.tool-prefix */
const TOOL_PREFIX = "msch-";

/** @hime5 msch.file-results.compute-concurrency */
const COMPUTE_CONCURRENCY = 64;

export interface FileCheck<Found> {
  readonly root: string;
  readonly name: string;
  readonly salt: readonly string[];
  readonly codec: Schema.Codec<readonly Found[], string>;
}

const computedFiles = <Found, Failure, Requirements>(
  listed: readonly Listed[],
  missing: readonly string[],
  foundIn: (entry: Listed) => Effect.Effect<readonly Found[], Failure, Requirements>,
): Effect.Effect<Computed<Found>, Failure, Requirements | RepositoryFiles> => {
  const wanted = new Set(missing);
  const entries = pipe(
    listed,
    Arr.filter(({ name }) => wanted.has(name)),
  );
  return Effect.forEach(
    entries,
    (entry) =>
      recordedInputs(foundIn(entry)).pipe(
        Effect.map(({ value, inputs }) => [entry.name, { result: value, inputs }] as const),
      ),
    { concurrency: COMPUTE_CONCURRENCY },
  ).pipe(Effect.map((pairs) => new Map(pairs)));
};

const storeOf = <Found>(
  check: FileCheck<Found>,
): Effect.Effect<ResultStore<Found>, never, RepositoryFiles> =>
  implementationFingerprint(import.meta.filename).pipe(
    Effect.map((implementation) => ({
      root: check.root,
      tool: `${TOOL_PREFIX}${check.name}`,
      salt: [implementation, ...check.salt],
      codec: check.codec,
    })),
  );

/** @internal */
export const cachedPerFile = <Found>(
  check: FileCheck<Found>,
): (<Failure, Requirements>(
  listed: readonly Listed[],
  foundIn: (entry: Listed) => Effect.Effect<readonly Found[], Failure, Requirements>,
) => Effect.Effect<readonly Found[], Failure, Requirements | RepositoryFiles>) =>
  Effect.fn(function* cachedFiles<Failure, Requirements>(
    listed: readonly Listed[],
    foundIn: (entry: Listed) => Effect.Effect<readonly Found[], Failure, Requirements>,
  ): Effect.fn.Return<readonly Found[], Failure, Requirements | RepositoryFiles> {
    const store = yield* storeOf(check);
    const units = pipe(
      listed,
      Arr.map(({ name }) => name),
    );
    const found = yield* cachedResults(store)(units, (missing) =>
      computedFiles(listed, missing, foundIn),
    );
    return Arr.flatten(found);
  });

/** @internal */
export const cachedScanText =
  <Found>(check: FileCheck<Found>) =>
  <Failure, Requirements>(
    listed: readonly Listed[],
    foundIn: (
      entry: Listed,
      source: string,
    ) => Effect.Effect<readonly Found[], Failure, Requirements>,
  ): Effect.Effect<readonly Found[], Failure, Requirements | RepositoryFiles> =>
    cachedPerFile(check)(listed, (entry) =>
      Effect.gen(function* scanFile() {
        const files = yield* RepositoryFiles;
        const source = yield* files.readFile(entry.file);
        return yield* Option.match(source, {
          onNone: () => Effect.succeed<readonly Found[]>([]),
          onSome: (text) => foundIn(entry, text),
        });
      }),
    );
