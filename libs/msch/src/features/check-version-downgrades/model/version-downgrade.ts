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

/** @hime5 msch.version-downgrade.rule Rule that forbids lowering a dependency, toolchain or engine version. */
const RULE: RuleName = "version-downgrade";

/** @hime5 msch.version-downgrade.read-concurrency How many version files are compared at once. */
const READ_CONCURRENCY = 16;

/** @hime5 msch.version-downgrade.readers Files that pin versions, each with the reader that lists its entries. */
const READERS: readonly (readonly [RegExp, (text: string) => readonly VersionEntry[]])[] = [
  [/(?:^|\/)package\.json$/u, manifestEntries],
  [/^pnpm-workspace\.yaml$/u, workspaceEntries],
  [/(?:^|\/)Cargo\.toml$/u, cargoEntries],
  [/(?:^|\/)rust-toolchain\.toml$/u, toolchainEntries],
];

const lowestOf = (spec: string): Option.Option<semver.SemVer> =>
  pipe(
    Option.liftThrowable(() => semver.minVersion(spec))(),
    Option.flatMap(Option.fromNullishOr),
    Option.orElse(() => Option.fromNullishOr(semver.coerce(spec))),
  );

const isLower = (before: string, after: string): boolean =>
  pipe(
    Option.all([lowestOf(before), lowestOf(after)]),
    Option.match({
      onNone: () => false,
      onSome: ([old, current]) => semver.lt(current, old),
    }),
  );

/** @hime5 msch.version-downgrade.first-line Line used when the lowered entry cannot be found in the text. */
const FIRST_LINE = 1;

const lineOf = (text: string, { name, spec }: VersionEntry): number =>
  pipe(
    Str.split(text, "\n"),
    Arr.findFirstIndex((line) => Str.includes(name)(line) && Str.includes(spec)(line)),
    Option.match({ onNone: () => FIRST_LINE, onSome: (index) => index + FIRST_LINE }),
  );

const message = (before: VersionEntry, after: VersionEntry): string =>
  `lowers ${after.key} from ${before.spec} to ${after.spec}. Never downgrade a dependency, toolchain or engine: fix what broke on the new version instead, or ask the owner.`;

interface Compared {
  readonly file: string;
  readonly text: string;
  readonly before: readonly VersionEntry[];
  readonly after: readonly VersionEntry[];
}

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
