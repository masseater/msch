import { bundleErrorDetail } from "@r_masseater/msch-workspace/bundle-error";
import { bundledEntries } from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { rolldown } from "rolldown";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.worker-bundles.rule */
const RULE: RuleName = "worker-bundle";

/** @hime5 msch.worker-bundles.bundle-concurrency */
const BUNDLE_CONCURRENCY = 4;

/** @hime5 msch.worker-bundles.platform-modules */
const PLATFORM_PREFIXES: readonly string[] = ["cloudflare:", "node:"];

/** @hime5 msch.worker-bundles.conditions */
const CONDITIONS = ["workerd", "worker", "browser", "import", "module", "default"];

/** @hime5 msch.worker-bundles.module-types */
const MODULE_TYPES = { ".sql": "text", ".txt": "text", ".html": "text" } as const;

const isPlatformModule = (id: string): boolean =>
  pipe(
    PLATFORM_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(id)),
  );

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
          external: isPlatformModule,
          resolve: { conditionNames: CONDITIONS },
          moduleTypes: MODULE_TYPES,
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
export const checkWorkerBundles = Effect.fn(function* checkWorkerBundles(root: string) {
  const files = yield* RepositoryFiles;
  const entries = yield* bundledEntries(root);
  const found = yield* Effect.forEach(entries, (entry) => bundleProblem(files.join(root, entry)), {
    concurrency: BUNDLE_CONCURRENCY,
  });
  return Arr.getSomes(found);
});
