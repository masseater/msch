import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option } from "effect";
import { rolldown } from "rolldown";

import { bundleErrorDetail } from "#/shared/lib/bundle-error.ts";
import { bundledEntries } from "#/shared/workspace/index.ts";

/** @hime5 msch.worker-bundles.rule Rule name for a Worker entry that fails to bundle. */
const RULE: RuleName = "worker-bundle";

/** @hime5 msch.worker-bundles.bundle-concurrency How many Worker entries are bundled at once. */
const BUNDLE_CONCURRENCY = 4;

/** @hime5 msch.worker-bundles.platform-modules Imports the Workers runtime provides, left external instead of bundled. */
const PLATFORM_MODULES = [/^cloudflare:/u, /^node:/u];

/** @hime5 msch.worker-bundles.conditions Export conditions resolved in the order a Workers deploy would pick them. */
const CONDITIONS = ["workerd", "worker", "browser", "import", "module", "default"];

const problemFor = problemInFile(RULE);

const problemOf = (file: string, detail: string): Problem =>
  problemFor(file, `does not bundle as a Worker, so the deploy would fail. ${detail}`);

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

/** @internal */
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
