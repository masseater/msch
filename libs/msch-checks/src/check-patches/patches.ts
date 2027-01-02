import { FOUNDATION_PACKAGE } from "@r_masseater/msch-vocabulary";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";
import semver from "semver";

import { patchedPackages } from "./patched-packages.ts";
import type { PatchedPackage } from "./patched-packages.ts";
import { recordsUnnamed } from "./records-unnamed.ts";
import { unnamedSpans } from "./unnamed-spans.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.patches.exact-key-rule */
const EXACT_KEY: RuleName = "exact-patch-key";

/** @hime5 msch.patches.unpatched-effect-rule */
const UNPATCHED_EFFECT: RuleName = "unpatched-effect";

/** @hime5 msch.patches.step */
const STEP = 1;

const exactKeyProblem = ({
  file,
  source,
  index,
  name,
  version,
}: PatchedPackage): Option.Option<Problem> =>
  pipe(
    version,
    Option.flatMap((written) => Option.fromNullishOr(semver.parse(written))),
    Option.map((exact) =>
      problemAtIndex(EXACT_KEY)(file, source)(
        index,
        `The patch of ${name} applies to ${exact.version} only. When ${name} moves to another version, pnpm stops with ERR_PNPM_UNUSED_PATCH and writes no lockfile. Write the key as "${name}@>=${exact.version} <${String(exact.major + STEP)}", so that pnpm tries the patch on the new version.`,
      ),
    ),
  );

const unpatchedProblems = Effect.fn(function* unpatchedProblems(
  root: string,
  patched: readonly PatchedPackage[],
) {
  if (
    pipe(
      patched,
      Arr.some(({ name }) => name === FOUNDATION_PACKAGE.effect),
    )
  ) {
    return [];
  }
  const spans = yield* unnamedSpans(root);
  return pipe(
    Arr.head(spans),
    Option.map(({ file, source, start }) =>
      problemAtIndex(UNPATCHED_EFFECT)(file, source)(
        start,
        `This repository calls Effect.fn without a name ${String(spans.length)} times, and the effect it installs records no span for such a call. Copy patches/effect.patch from the repository of @r_masseater/msch and list it in patchedDependencies of pnpm-workspace.yaml, which names the span after the generator function.`,
      ),
    ),
    Option.toArray,
  );
});

/** @internal */
export const patchProblems = Effect.fn(function* patchProblems(
  root: string,
  recordsUnnamedSpans: boolean,
) {
  const patched = yield* patchedPackages(root);
  const exactKeys = pipe(patched, Arr.map(exactKeyProblem), Arr.getSomes);
  if (recordsUnnamedSpans) {
    return exactKeys;
  }
  return [...exactKeys, ...(yield* unpatchedProblems(root, patched))];
});

/** @internal */
export const checkPatches = Effect.fn(function* checkPatches(root: string) {
  const recordsUnnamedSpans = yield* recordsUnnamed;
  return yield* patchProblems(root, recordsUnnamedSpans);
});
