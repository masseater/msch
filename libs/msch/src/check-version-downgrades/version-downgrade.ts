import { baseName } from "@r_masseater/quinvaro/path";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, DateTime, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import type { HttpClient } from "effect/http";
import semver from "semver";

import { baseRevision } from "#/base-revision.ts";
import { npmPublishTimes } from "#/registry-releases.ts";

import {
  cargoEntries,
  manifestEntries,
  toolchainEntries,
  workspaceEntries,
} from "./version-entries.ts";
import type { VersionEntry } from "./version-entries.ts";

/** @hime5 msch.version-downgrade.rule */
const RULE: RuleName = "version-downgrade";

/** @hime5 msch.version-downgrade.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.version-downgrade.readers */
const READERS: readonly (readonly [
  (name: string) => boolean,
  (text: string) => readonly VersionEntry[],
])[] = [
  [(name): boolean => baseName(name) === "package.json", manifestEntries],
  [(name): boolean => name === "pnpm-workspace.yaml", workspaceEntries],
  [(name): boolean => baseName(name) === "Cargo.toml", cargoEntries],
  [(name): boolean => baseName(name) === "rust-toolchain.toml", toolchainEntries],
];

const lowestOf = (spec: string): Option.Option<semver.SemVer> =>
  pipe(
    Option.liftThrowable(() => semver.minVersion(spec))(),
    Option.flatMap(Option.fromNullishOr),
    Option.orElse(() => Option.fromNullishOr(semver.coerce(spec))),
  );

const lowered = (
  before: string,
  after: string,
): Option.Option<readonly [semver.SemVer, semver.SemVer]> =>
  pipe(
    Option.all([lowestOf(before), lowestOf(after)]),
    Option.filter(([old, current]) => semver.lt(current, old)),
  );

const sameRelease = (old: semver.SemVer, current: semver.SemVer): boolean =>
  old.major === current.major && old.minor === current.minor && old.patch === current.patch;

const publishedAt =
  (times: Readonly<Record<string, string>>) =>
  (version: semver.SemVer): Option.Option<DateTime.Utc> =>
    pipe(Rec.get(times, version.version), Option.flatMap(DateTime.make));

const publishedLater = (
  name: string,
  old: semver.SemVer,
  current: semver.SemVer,
): Effect.Effect<boolean, never, HttpClient.HttpClient> =>
  npmPublishTimes(name).pipe(
    Effect.map((times) =>
      pipe(
        Option.all([publishedAt(times)(old), publishedAt(times)(current)]),
        Option.exists(([before, after]) => DateTime.isGreaterThan(after, before)),
      ),
    ),
    Effect.orElseSucceed(() => false),
  );

const isDowngrade = (
  old: VersionEntry,
  entry: VersionEntry,
): Effect.Effect<boolean, never, HttpClient.HttpClient> =>
  pipe(
    lowered(old.spec, entry.spec),
    Option.match({
      onNone: () => Effect.succeed(false),
      onSome: ([before, after]) => {
        if (entry.npm && sameRelease(before, after)) {
          return publishedLater(entry.name, before, after).pipe(Effect.map((later) => !later));
        }
        return Effect.succeed(true);
      },
    }),
  );

/** @hime5 msch.version-downgrade.first-line */
const FIRST_LINE = 1;

const lineOf = (text: string, { name, spec }: VersionEntry): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes(name)(line) && Str.includes(spec)(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

const message = (before: VersionEntry, after: VersionEntry): string =>
  `lowers ${after.key} from ${before.spec} to ${after.spec}. Never downgrade a dependency, toolchain or engine: fix what broke on the new version instead, or ask the owner.`;

/** @hime5 msch.version-downgrade.compared */
interface Compared {
  readonly file: string;
  readonly text: string;
  readonly before: readonly VersionEntry[];
  readonly after: readonly VersionEntry[];
}

const downgradesIn = ({
  file,
  text,
  before,
  after,
}: Compared): Effect.Effect<readonly Problem[], never, HttpClient.HttpClient> => {
  const previous = Rec.fromEntries(
    pipe(
      before,
      Arr.map((entry) => [entry.key, entry] as const),
    ),
  );
  return Effect.filter(
    pipe(
      after,
      Arr.flatMap((entry) =>
        pipe(
          Rec.get(previous, entry.key),
          Option.map((old) => [old, entry] as const),
          Option.toArray,
        ),
      ),
    ),
    ([old, entry]) => isDowngrade(old, entry),
    { concurrency: READ_CONCURRENCY },
  ).pipe(
    Effect.map(
      Arr.map(([old, entry]): Problem => ({
        file,
        line: lineOf(text, entry),
        column: FIRST_LINE,
        rule: RULE,
        message: message(old, entry),
      })),
    ),
  );
};

/** @internal */
export const checkDowngrades = Effect.fn("checkDowngrades")(function* checkDowngrades(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const base = yield* baseRevision(root);
  if (Option.isNone(base)) {
    return [];
  }
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(
      listed,
      Arr.flatMap((name) =>
        pipe(
          READERS,
          Arr.findFirst(([matches]) => matches(name)),
          Option.map(([, read]) => [name, read] as const),
          Option.toArray,
        ),
      ),
    ),
    ([name, read]) =>
      Effect.gen(function* compare() {
        const file = files.join(root, name);
        const current = yield* files.readFile(file);
        const previous = yield* files.readAtRevision(root, base.value, name);
        return yield* pipe(
          Option.all([previous, current]),
          Option.match({
            onNone: () => Effect.succeed<readonly Problem[]>([]),
            onSome: ([before, after]) =>
              downgradesIn({ file, text: after, before: read(before), after: read(after) }),
          }),
        );
      }),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
