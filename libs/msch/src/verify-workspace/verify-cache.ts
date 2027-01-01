import {
  Array as Arr,
  Console,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { fieldsOf, itemsOf, jsonText, parsedJson } from "./verify-json.ts";
import type { FieldRecord } from "./verify-json.ts";

/** @hime5 msch.verify-cache.hit */
const HIT = "hit";

/** @hime5 msch.verify-cache.unknown */
const UNKNOWN = "unknown";

/** @hime5 msch.verify-cache.without-cache */
const WITHOUT_CACHE = "none";

/** @hime5 msch.verify-cache.no-reason */
const NO_REASON = "";

/** @hime5 msch.verify-cache.locked */
const LOCKED: readonly string[] = [
  "Failed to initialize cache: database is locked",
  "✗ Cache lookup failed: database is locked",
  "✗ Cache update failed: database is locked",
];

/** @hime5 msch.verify-cache.report */
export type CacheReport =
  | { readonly kind: "none" }
  | { readonly kind: "hit" }
  | { readonly kind: "unknown" }
  | { readonly kind: "not-hit"; readonly status: string; readonly reason: string };

const fieldOf = (value: unknown, key: string): Option.Option<unknown> =>
  fieldsOf(value).pipe(Option.flatMap((fields) => Rec.get(fields, key)));

const stepsOf = (entry: unknown): readonly unknown[] =>
  fieldOf(entry, "steps").pipe(
    Option.flatMap(itemsOf),
    Option.getOrElse((): readonly unknown[] => []),
  );

const cachesOf = (text: string): readonly FieldRecord[] =>
  pipe(
    parsedJson(text),
    Option.flatMap((json) => fieldOf(json, "plan")),
    Option.flatMap(fieldsOf),
    Option.map(Rec.values),
    Option.getOrElse((): readonly unknown[] => []),
    Arr.flatMap(stepsOf),
    Arr.flatMap((step) => Option.toArray(fieldOf(step, "cache").pipe(Option.flatMap(fieldsOf)))),
  );

const statusOf = (cache: FieldRecord): string =>
  pipe(
    Rec.get(cache, "status"),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => UNKNOWN),
  );

const reasonOf = (cache: FieldRecord): string =>
  pipe(
    Rec.get(cache, "changes"),
    Option.flatMap(itemsOf),
    Option.flatMap(Arr.head),
    Option.map(jsonText),
    Option.getOrElse(() => NO_REASON),
  );

const settledReport = (caches: readonly FieldRecord[]): CacheReport => {
  if (Arr.isReadonlyArrayEmpty(caches)) {
    return { kind: WITHOUT_CACHE };
  }
  return { kind: HIT };
};

/** @internal */
export const reportOf = (text: string): CacheReport => {
  const caches = cachesOf(text);
  return pipe(
    Arr.findFirst(caches, (cache) => statusOf(cache) !== HIT),
    Option.match({
      onNone: () => settledReport(caches),
      onSome: (cache): CacheReport => ({
        kind: "not-hit",
        status: statusOf(cache),
        reason: reasonOf(cache),
      }),
    }),
  );
};

/** @internal */
export const isLockedOut = (output: string): boolean =>
  pipe(
    Str.split(output, "\n"),
    Arr.some((line) =>
      pipe(
        LOCKED,
        Arr.some((message) => Str.startsWith(message)(line)),
      ),
    ),
  );

/** @hime5 msch.verify-cache.unknown-report */
const UNKNOWN_REPORT: CacheReport = { kind: UNKNOWN };

/** @internal */
export const cacheReportOf = ({
  args,
  env,
  cwd,
}: {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: Option.Option<string>;
}): Effect.Effect<CacheReport, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* dryRunning() {
    const handle = yield* ChildProcess.make(
      "vp",
      ["run", "--dry-run", "--json", "--ignore-depends-on", ...args],
      {
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
        extendEnv: true,
        env,
        ...Option.match(cwd, { onNone: () => ({}), onSome: (directory) => ({ cwd: directory }) }),
      },
    );
    const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
    yield* handle.exitCode;
    return reportOf(text);
  }).pipe(
    Effect.scoped,
    Effect.tapError(({ message }) =>
      Console.error(
        `msch verify: the cache state of ${Arr.join(args, " ")} could not be read, so it is recorded as unknown: ${message}`,
      ),
    ),
    Effect.orElseSucceed(() => UNKNOWN_REPORT),
  );
