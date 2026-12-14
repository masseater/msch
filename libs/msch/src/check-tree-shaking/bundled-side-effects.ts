import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { packageJsonAbove } from "@r_masseater/node-repo/kestrion/node";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, String as Str, pipe } from "effect";

import { problemAtIndex } from "#/text-position.ts";

import type { Located } from "./optional-peers.ts";
import type { Used } from "./usage.ts";

/** @hime5 msch.bundled-side-effects.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.bundled-side-effects.start */
const START = 0;

/** @hime5 msch.bundled-side-effects.bundled-rule */
const BUNDLED_RULE: RuleName = "bundled-side-effects";

/** @hime5 msch.bundled-side-effects.name-key */
const NAME_KEY = '"name"';

/** @hime5 msch.bundled-side-effects.bundled */
export interface Bundled {
  readonly root: string;
  readonly directory: string;
  readonly located: Located;
  readonly used: readonly Used[];
}

/** @hime5 msch.bundled-side-effects.undeclared */
interface Undeclared {
  readonly directory: string;
  readonly name: string;
}

const packageDirectoryOf =
  (manifests: ReadonlySet<string>, files: RepositoryFiles["Service"]) =>
  (module: string): Option.Option<string> =>
    pipe(
      packageJsonAbove(files.dirname(module)),
      Option.filter((manifest) => manifests.has(manifest)),
      Option.map((manifest) => files.dirname(manifest)),
    );

const undeclaredAt = Effect.fn("undeclaredAt")(function* undeclaredAt(directory: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(directory, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.filter(({ sideEffects }) => Predicate.isUndefined(sideEffects) || sideEffects === true),
    Option.map(({ name }): Undeclared => ({ directory, name: name ?? directory })),
  );
});

const undeclaredMessage =
  (files: RepositoryFiles["Service"], root: string) =>
  ({ directory, name }: Undeclared): string =>
    `bundles modules of \`${name}\`, whose package.json does not declare "sideEffects". A bundler reads that field from the package that owns each module, so it keeps every module that \`${name}\` re-exports, together with what those modules import, even when this package uses none of them. Declare "sideEffects": false in ${files.relative(root, files.join(directory, PACKAGE_JSON_FILE))}, and keep a module that must run for its effect out of that package.`;

const nameIndex = (source: string): number =>
  pipe(
    Str.indexOf(NAME_KEY)(source),
    Option.getOrElse(() => START),
  );

/** @internal */
export const bundledSideEffectProblems = Effect.fn("bundledSideEffectProblems")(
  function* bundledSideEffectProblems({ root, directory, located, used }: Bundled) {
    const files = yield* RepositoryFiles;
    const names = yield* files.ownedFiles(root);
    const owned = pipe(
      names,
      Arr.map((name) => files.join(root, name)),
    );
    const manifests = new Set(
      pipe(
        owned,
        Arr.filter((file) => files.basename(file) === PACKAGE_JSON_FILE),
      ),
    );
    const ownedSet = new Set(owned);
    const directories = pipe(
      used,
      Arr.flatMap(({ modules }) => modules),
      Arr.filter((module) => ownedSet.has(module)),
      Arr.flatMap((module) => Option.toArray(packageDirectoryOf(manifests, files)(module))),
      Arr.dedupe,
      Arr.filter((found) => found !== directory),
      Arr.sortBy(Order.String),
    );
    const undeclared = yield* Effect.forEach(directories, undeclaredAt, {
      concurrency: READ_CONCURRENCY,
    });
    const at = problemAtIndex(BUNDLED_RULE)(located.file, located.source);
    const index = nameIndex(located.source);
    return pipe(
      Arr.getSomes(undeclared),
      Arr.map((found) => at(index, undeclaredMessage(files, root)(found))),
    );
  },
);
