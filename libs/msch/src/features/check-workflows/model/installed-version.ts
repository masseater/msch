import { readWorkspaceManifest } from "@pnpm/workspace.workspace-manifest-reader";
import { Effect, Option, String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };

/**
 * Caret or tilde of a version range, stripped to compare the exact version.
 * @hime5 msch.installed-version.range-prefix
 */
const RANGE_PREFIX = /^[\^~]/u;

/**
 * The msch version running now and the one the workspace catalog declares.
 * @internal
 */
export interface Versions {
  readonly installed: string;
  readonly declared: Option.Option<string>;
}

/**
 * Explains a mismatch between the running msch and the declared one, since written files would not
 * match the expected checks.
 * @internal
 */
export const staleProblem = ({ installed, declared }: Versions): Option.Option<string> =>
  pipe(
    declared,
    Option.map(Str.replace(RANGE_PREFIX, "")),
    Option.filter((exact) => exact !== installed),
    Option.map(
      (exact) =>
        `msch ${installed} is installed, but the repository declares ${exact}, so the files it writes would not match what the current checks expect. Run \`vp install\`, then run \`msch ci\` again.`,
    ),
  );

/** Reads the msch version declared in the pnpm workspace catalog. */
const declaredIn = (root: string): Effect.Effect<Option.Option<string>> =>
  Effect.promise(() => readWorkspaceManifest(root)).pipe(
    Effect.map((workspace) =>
      pipe(
        Option.fromNullishOr(workspace),
        Option.flatMapNullishOr(({ catalog }) => catalog),
        Option.flatMapNullishOr((catalog) => catalog[manifest.name]),
      ),
    ),
  );

/**
 * Tells whether the running msch differs from the version the repository declares, asking for an
 * install first.
 * @internal
 */
export const installedVersionProblem = (root: string): Effect.Effect<Option.Option<string>> =>
  declaredIn(root).pipe(
    Effect.map((declared) => staleProblem({ installed: manifest.version, declared })),
  );
