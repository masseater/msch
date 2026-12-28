import { Array as Arr, Effect, Schema, pipe } from "effect";

import { repositoryOf } from "./existence.ts";
import type { VersionedPackageJson } from "./manifest.ts";
import { environmentOf } from "./manifest.ts";
import { packageOf, separateNativesOf } from "./native-package.ts";
import { hasName } from "./npm-lookup.ts";

/** @hime5 msch.missing-names.lookup-concurrency */
const LOOKUP_CONCURRENCY = 8;

const taggedError = Schema.TaggedError;

/** @internal */
export class MissingNames extends taggedError<MissingNames, { readonly brand: unique symbol }>()(
  "MissingNames",
  { message: Schema.String },
) {}

const stepsFor = (names: readonly string[], repository: string, environment: string): string =>
  Arr.join(
    [
      `npm has no package named ${Arr.join(names, ", ")}, and it lets a workflow publish only to a name that exists. Do this once for each name:`,
      '1. In an empty directory, write a package.json that has only the name and "version": "0.0.0", and run npm publish --access public.',
      `2. In the settings of the package on npmjs.com, add a trusted publisher: GitHub Actions, the repository ${repository}, the workflow publish.yml and the environment ${environment}.`,
      "3. Run this workflow again.",
    ],
    "\n",
  );

/** @internal */
export const requireNames = Effect.fn(function* requireNames(manifest: VersionedPackageJson) {
  const names = [
    manifest.name,
    ...pipe(
      separateNativesOf(manifest),
      Arr.map((native) => packageOf(native).name),
    ),
  ];
  const missing = yield* Effect.filter(names, (name) => Effect.map(hasName(name), (has) => !has), {
    concurrency: LOOKUP_CONCURRENCY,
  });
  if (Arr.isReadonlyArrayEmpty(missing)) {
    return names;
  }
  const repository = yield* repositoryOf;
  return yield* MissingNames.make({
    message: stepsFor(missing, repository, environmentOf(manifest)),
  });
});
