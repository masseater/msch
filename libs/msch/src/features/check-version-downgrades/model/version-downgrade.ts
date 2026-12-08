import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import semver from "semver";

import { baseRevision } from "#/shared/lib/base-revision.ts";

import {
  cargoEntries,
  manifestEntries,
  toolchainEntries,
  workspaceEntries,
} from "./version-entries.ts";
import type { VersionEntry } from "./version-entries.ts";

/**
 * Rule that forbids lowering a dependency, toolchain or engine version.
 * @hime5 msch.version-downgrade.rule
 */
const RULE: RuleName = "version-downgrade";

/**
 * How many version files are compared at once.
 * @hime5 msch.version-downgrade.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Files that pin versions, each with the reader that lists its entries.
 * @hime5 msch.version-downgrade.readers
 */
const READERS: readonly (readonly [RegExp, (text: string) => readonly VersionEntry[]])[] = [
  [/(?:^|\/)package\.json$/u, manifestEntries],
  [/^pnpm-workspace\.yaml$/u, workspaceEntries],
  [/(?:^|\/)Cargo\.toml$/u, cargoEntries],
  [/(?:^|\/)rust-toolchain\.toml$/u, toolchainEntries],
];

/** Reads the lowest version a range allows. */
const lowestOf = (spec: string): Option.Option<semver.SemVer> =>
  pipe(
    Option.liftThrowable(() => semver.minVersion(spec))(),
    Option.flatMap(Option.fromNullishOr),
    Option.orElse(() => Option.fromNullishOr(semver.coerce(spec))),
  );

/** Tells whether a new range allows only versions below the old one. */
const isLower = (before: string, after: string): boolean =>
  pipe(
    Option.all([lowestOf(before), lowestOf(after)]),
    Option.match({
      onNone: () => false,
      onSome: ([old, current]) => semver.lt(current, old),
    }),
  );

/**
 * Line used when the lowered entry cannot be found in the text.
 * @hime5 msch.version-downgrade.first-line
 */
const FIRST_LINE = 1;

/** Finds the line that holds a version entry. */
const lineOf = (text: string, { name, spec }: VersionEntry): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes(name)(line) && Str.includes(spec)(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

/** Explains that a downgrade is not allowed and what to do instead. */
const message = (before: VersionEntry, after: VersionEntry): string =>
  `lowers ${after.key} from ${before.spec} to ${after.spec}. Never downgrade a dependency, toolchain or engine: fix what broke on the new version instead, or ask the owner.`;

/** One version file before and after the change. */
interface Compared {
  readonly file: string;
  readonly text: string;
  readonly before: readonly VersionEntry[];
  readonly after: readonly VersionEntry[];
}

/** Reports every entry of a file whose version went down. */
const downgradesIn = ({ file, text, before, after }: Compared): readonly Problem[] => {
  const previous = Rec.fromEntries(
    pipe(
      before,
      Arr.map((entry) => [entry.key, entry] as const),
    ),
  );
  return pipe(
    after,
    Arr.flatMap((entry) =>
      pipe(
        Rec.get(previous, entry.key),
        Option.filter((old) => isLower(old.spec, entry.spec)),
        Option.map((old): Problem => ({
          file,
          line: lineOf(text, entry),
          column: FIRST_LINE,
          rule: RULE,
          message: message(old, entry),
        })),
        Option.toArray,
      ),
    ),
  );
};

/**
 * Compares version files with the base branch and reports every lowered version.
 * @internal
 */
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
          Arr.findFirst(([pattern]) => pattern.test(name)),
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
        return pipe(
          Option.all([previous, current]),
          Option.map(([before, after]) =>
            downgradesIn({ file, text: after, before: read(before), after: read(after) }),
          ),
          Option.getOrElse((): readonly Problem[] => []),
        );
      }),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
