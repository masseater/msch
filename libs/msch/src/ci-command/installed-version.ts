import { readWorkspaceManifest } from "@pnpm/workspace.workspace-manifest-reader";
import { Effect, Option, String as Str, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };

const withoutRangePrefix = (spec: string): string => {
  if (Str.startsWith("^")(spec) || Str.startsWith("~")(spec)) {
    return Str.slice("^".length)(spec);
  }
  return spec;
};

/**
 * @hime5 msch.installed-version.versions
 * @internal
 */
export interface Versions {
  readonly installed: string;
  readonly declared: Option.Option<string>;
}

/** @internal */
export const staleProblem = ({ installed, declared }: Versions): Option.Option<string> =>
  pipe(
    declared,
    Option.map(withoutRangePrefix),
    Option.filter((exact) => exact !== installed),
    Option.map(
      (exact) =>
        `msch ${installed} is installed, but the repository declares ${exact}, so the files it writes would not match what the current checks expect. Run \`vp install\`, then run \`msch ci\` again.`,
    ),
  );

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

/** @internal */
export const installedVersionProblem = (root: string): Effect.Effect<Option.Option<string>> =>
  declaredIn(root).pipe(
    Effect.map((declared) => staleProblem({ installed: manifest.version, declared })),
  );
