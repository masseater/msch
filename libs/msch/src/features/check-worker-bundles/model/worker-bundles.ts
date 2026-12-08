import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";
import { rolldown } from "rolldown";

import { bundleErrorDetail } from "#/shared/lib/bundle-error.ts";
import { bundledEntries } from "#/shared/workspace/index.ts";

/**
 * Rule name for a Worker entry that fails to bundle.
 * @hime5 msch.worker-bundles.rule
 */
const RULE: RuleName = "worker-bundle";

/**
 * How many Worker entries are bundled at once.
 * @hime5 msch.worker-bundles.bundle-concurrency
 */
const BUNDLE_CONCURRENCY = 4;

/**
 * Imports the Workers runtime provides, left external instead of bundled.
 * @hime5 msch.worker-bundles.platform-modules
 */
const PLATFORM_MODULES = [/^cloudflare:/u, /^node:/u];

/**
 * Export conditions resolved in the order a Workers deploy would pick them.
 * @hime5 msch.worker-bundles.conditions
 */
const CONDITIONS = ["workerd", "worker", "browser", "import", "module", "default"];

/** Reports a problem in a file under the bundling rule. */
const problemFor = problemInFile(RULE);

/** Explains that an entry would fail to deploy, with the bundler's detail. */
const problemOf = (file: string, detail: string): Problem =>
  problemFor(file, `does not bundle as a Worker, so the deploy would fail. ${detail}`);

/** Bundles one entry the way a Worker deploy would and returns a problem when it fails. */
const bundleProblem = (file: string): Effect.Effect<Option.Option<Problem>> =>
  Effect.gen(function* bundle() {
    const built = yield* Effect.tryPromise({
      try: () =>
        rolldown({
          input: file,
          platform: "neutral",
          external: PLATFORM_MODULES,
          resolve: { conditionNames: CONDITIONS },
          logLevel: "silent",
        }),
      catch: bundleErrorDetail,
    });
    yield* Effect.tryPromise({
      try: () => built.generate({ format: "esm" }),
      catch: bundleErrorDetail,
    });
    yield* Effect.promise(() => built.close());
  }).pipe(
    Effect.match({
      onSuccess: () => Option.none<Problem>(),
      onFailure: (detail) => Option.some(problemOf(file, detail)),
    }),
  );

/**
 * Catches Worker entries that would fail at deploy time by bundling each one before it ships.
 * @internal
 */
export const checkWorkerBundles = Effect.fn("checkWorkerBundles")(function* checkWorkerBundles(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const entries = yield* bundledEntries(root);
  const found = yield* Effect.forEach(entries, (entry) => bundleProblem(files.join(root, entry)), {
    concurrency: BUNDLE_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
