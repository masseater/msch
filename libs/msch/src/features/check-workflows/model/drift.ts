import { Array as Arr, pipe } from "effect";

import { refsIn, withoutRefs } from "./shared-actions.ts";

/**
 * Number of distinct shared-action refs allowed before workflows count as pinned to different
 * versions.
 * @hime5 msch.drift.single-ref
 */
const SINGLE_REF = 1;

/**
 * A workflow file that differs from what msch ci would write, and whether setup steps, refs or the
 * rest differ.
 * @internal
 */
export interface CiDrift {
  readonly file: string;
  readonly reason: "setup" | "ref" | "workflow";
}

/**
 * A workflow file's text, read to find the shared-action refs it pins.
 * @internal
 */
export interface Pinned {
  readonly file: string;
  readonly source: string;
}

/**
 * A workflow's text before, after the setup rewrite, and after the full rewrite, compared to tell
 * which stage changed it.
 * @internal
 */
export interface Stages {
  readonly file: string;
  readonly previous: string;
  readonly setup: string;
  readonly source: string;
}

/**
 * Reports every pinning workflow when the repository pins shared actions at more than one ref.
 * @internal
 */
export const refDrift = (sources: readonly Pinned[]): readonly CiDrift[] => {
  const pinned = pipe(
    sources,
    Arr.filter(({ source }) => !Arr.isReadonlyArrayEmpty(refsIn(source))),
  );
  const distinct = new Set(
    pipe(
      pinned,
      Arr.flatMap(({ source }) => refsIn(source)),
    ),
  );
  if (distinct.size <= SINGLE_REF) {
    return [];
  }
  return pipe(
    pinned,
    Arr.map(({ file }): CiDrift => ({ file, reason: "ref" })),
  );
};

/**
 * Reports workflows whose setup steps or other content would change, ignoring ref differences.
 * @internal
 */
export const changeDrift = (changes: readonly Stages[]): readonly CiDrift[] =>
  pipe(
    changes,
    Arr.flatMap(({ file, previous, setup, source }) =>
      pipe(
        [
          { reason: "setup", before: previous, after: setup },
          { reason: "workflow", before: setup, after: source },
        ] as const,
        Arr.filter(({ before, after }) => withoutRefs(before) !== withoutRefs(after)),
        Arr.map(({ reason }): CiDrift => ({ file, reason })),
      ),
    ),
  );
