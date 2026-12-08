import { Array as Arr, pipe } from "effect";

import { refsIn, withoutRefs } from "./shared-actions.ts";

/** @hime5 msch.drift.single-ref Number of distinct shared-action refs allowed before workflows count as pinned to different versions. */
const SINGLE_REF = 1;

/** @internal */
export interface CiDrift {
  readonly file: string;
  readonly reason: "setup" | "ref" | "workflow";
}

/** @internal */
export interface Pinned {
  readonly file: string;
  readonly source: string;
}

/** @internal */
export interface Stages {
  readonly file: string;
  readonly previous: string;
  readonly setup: string;
  readonly source: string;
}

/** @internal */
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

/** @internal */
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
