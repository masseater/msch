import { Array as Arr, Effect } from "effect";

import { checkLicenseFiles } from "./license-files.ts";
import { checkPublishedReadme } from "./published-readme.ts";
import { checkPublishedTests } from "./published-tests.ts";

/** @internal */
export const checkPublishedPackage = Effect.fn(function* checkPublishedPackage(root: string) {
  const found = yield* Effect.all(
    [checkLicenseFiles(root), checkPublishedReadme(root), checkPublishedTests(root)],
    { concurrency: "unbounded" },
  );
  return Arr.flatten(found);
});
