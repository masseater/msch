import { Array as Arr, pipe } from "effect";

import type { Planned } from "./added-files.ts";
import { withoutCacheVerify } from "./cache-jobs.ts";
import { withFinishJob } from "./finish-jobs.ts";
import { rewriteDocument, setupDefaultsOf } from "./rewrite-document.ts";
import type { Rewritten } from "./rewrite-document.ts";

/** @hime5 msch.rewrite-sources.source */
export type Source = Pick<Planned, "file" | "source"> & {
  readonly name: string;
};

/** @hime5 msch.rewrite-sources.rewritten-source */
interface RewrittenSource extends Source {
  readonly rewritten: Rewritten;
}

const settle = (actions: readonly Source[], known: ReadonlySet<string>): ReadonlySet<string> => {
  const next = new Set(
    pipe(
      actions,
      Arr.filter(({ source }) => rewriteDocument({ source, localSetups: known }).includesSetup),
      Arr.map(({ name }) => name),
    ),
  );
  if (next.size === known.size) {
    return known;
  }
  return settle(actions, next);
};

const rewriteAll = (
  sources: readonly Source[],
  localSetups: ReadonlySet<string>,
  setupDefaults: ReturnType<typeof setupDefaultsOf>,
): readonly RewrittenSource[] =>
  pipe(
    sources,
    Arr.map((found) => ({
      file: found.file,
      name: found.name,
      source: found.source,
      rewritten: rewriteDocument({
        source: withoutCacheVerify(found),
        localSetups,
        setupDefaults,
      }),
    })),
  );

const finished = (result: RewrittenSource): RewrittenSource => ({
  ...result,
  rewritten: { ...result.rewritten, source: withFinishJob(result.rewritten.source) },
});

/** @internal */
export const finishedOnce = (results: readonly RewrittenSource[]): readonly RewrittenSource[] =>
  pipe(results, Arr.map(finished));

/** @hime5 msch.rewrite-sources.rewriter */
interface Rewriter {
  readonly localSetups: ReadonlySet<string>;
  readonly rewritten: (sources: readonly Source[]) => readonly RewrittenSource[];
}

/** @internal */
export const rewriterWith = (actions: readonly Source[]): Rewriter => {
  const localSetups = settle(actions, new Set());
  const setupDefaults = setupDefaultsOf(actions, localSetups);
  return { localSetups, rewritten: (sources) => rewriteAll(sources, localSetups, setupDefaults) };
};
