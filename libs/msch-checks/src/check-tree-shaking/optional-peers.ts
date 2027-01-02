import { isBinEntry } from "@r_masseater/msch-workspace/package";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { optionalPeerNames } from "@r_masseater/pnpm-files";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { stackPackagesOf } from "./manifest.ts";
import type { Used } from "./usage.ts";

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.optional-peers.required-rule */
const REQUIRED_RULE: RuleName = "required-peer";

/** @hime5 msch.optional-peers.start */
const START = 0;

/** @hime5 msch.optional-peers.peer-meta-key */
const PEER_META_KEY = '"peerDependenciesMeta"';

/** @hime5 msch.optional-peers.located */
export interface Located {
  readonly file: string;
  readonly source: string;
}

const loadsAtStartup =
  (name: string) =>
  ({ startup }: Used): boolean =>
    Arr.contains(startup, name);

const labelsOf = (importers: readonly Used[]): string =>
  pipe(
    importers,
    Arr.map(({ entry }) => `\`${entry.label}\``),
    Arr.dedupe,
    Arr.join(", "),
  );

const positionIn = (located: Located, name: string): Pick<Problem, "line" | "column"> => {
  const section = Option.getOrElse(Str.indexOf(PEER_META_KEY)(located.source), () => START);
  const rest = Str.slice(section)(located.source);
  return positionOf(located.source)(
    section + Option.getOrElse(Str.indexOf(`"${name}"`)(rest), () => START),
  );
};

const requiredPeerAdvice = (fromStack: boolean): string => {
  if (fromStack) {
    return "Make it a required peer by removing it from peerDependenciesMeta; it comes from the stack catalog, so every project that installs this package already has it.";
  }
  return "Make it a required peer by removing it from peerDependenciesMeta when every project that installs this package already has it, or move it to dependencies, which count toward the installSize of the published-library preset.";
};

const librariesIn = (used: readonly Used[]): readonly Used[] =>
  pipe(
    used,
    Arr.filter(({ entry }) => !isBinEntry(entry)),
  );

/** @hime5 msch.optional-peers.peering */
export interface Peering {
  readonly located: Located;
  readonly manifest: PackageJson;
  readonly used: readonly Used[];
}

export const requiredPeerProblems = ({ located, manifest, used }: Peering): readonly Problem[] => {
  const libraries = librariesIn(used);
  const stack = stackPackagesOf(manifest);
  return pipe(
    optionalPeerNames(manifest),
    Arr.flatMap((name) => {
      const bins = pipe(
        used,
        Arr.filter((entry) => isBinEntry(entry.entry) && loadsAtStartup(name)(entry)),
      );
      const everyLibrary = pipe(
        libraries,
        Option.liftPredicate(
          (all) => Arr.isReadonlyArrayNonEmpty(all) && pipe(all, Arr.every(loadsAtStartup(name))),
        ),
        Option.getOrElse((): readonly Used[] => []),
      );
      const importers = Arr.appendAll(bins, everyLibrary);
      if (!Arr.isArrayNonEmpty(importers)) {
        return [];
      }
      return [
        {
          file: located.file,
          ...positionIn(located, name),
          rule: REQUIRED_RULE,
          message: `${name} is an optional peer, but ${labelsOf(importers)} import it at startup, so installing the package without it breaks them. ${requiredPeerAdvice(Arr.contains(stack, name))}`,
        },
      ];
    }),
  );
};
