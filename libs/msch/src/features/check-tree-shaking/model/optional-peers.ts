import { optionalPeerNames } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { isBinEntry } from "#/shared/package/index.ts";

import { stackPackagesOf } from "./manifest.ts";
import type { Used } from "./usage.ts";

/**
 * Rule reported for a dependency imported only by some library entries, which should be an optional
 * peer.
 * @hime5 msch.optional-peers.rule
 */
const RULE: RuleName = "optional-peer";

/**
 * Rule reported for an optional peer that some entry loads at startup, so it must be required.
 * @hime5 msch.optional-peers.required-rule
 */
const REQUIRED_RULE: RuleName = "required-peer";

/**
 * Offset used when a key is absent, and the lower bound of importer counts.
 * @hime5 msch.optional-peers.start
 */
const START = 0;

/**
 * Number of library entries at or below which no dependency can be partial, so the check is
 * skipped.
 * @hime5 msch.optional-peers.single
 */
const SINGLE = 1;

/**
 * Quoted manifest section where an optional-peer finding is located.
 * @hime5 msch.optional-peers.dependencies-key
 */
const DEPENDENCIES_KEY = '"dependencies"';

/**
 * Quoted manifest section where a required-peer finding is located.
 * @hime5 msch.optional-peers.peer-meta-key
 */
const PEER_META_KEY = '"peerDependenciesMeta"';

/** A manifest file with its text, so findings can be placed on a line and column. */
export interface Located {
  readonly file: string;
  readonly source: string;
}

/** Tells whether an entry's bundle imports a given package at all. */
const importsPackage =
  (name: string) =>
  ({ packages }: Used): boolean =>
    Arr.contains(packages, name);

/** Tells whether an entry imports a given package on its startup path rather than lazily. */
const loadsAtStartup =
  (name: string) =>
  ({ startup }: Used): boolean =>
    Arr.contains(startup, name);

/** Lists the distinct entry labels of importers for a finding message. */
const labelsOf = (importers: readonly Used[]): string =>
  pipe(
    importers,
    Arr.map(({ entry }) => `\`${entry.label}\``),
    Arr.dedupe,
    Arr.join(", "),
  );

/**
 * Finds where a package name appears inside a manifest section, falling back to the section or file
 * start.
 */
const positionIn = (
  located: Located,
  key: string,
  name: string,
): Pick<Problem, "line" | "column"> => {
  const section = Option.getOrElse(Str.indexOf(key)(located.source), () => START);
  const rest = Str.slice(section)(located.source);
  return positionOf(located.source)(
    section + Option.getOrElse(Str.indexOf(`"${name}"`)(rest), () => START),
  );
};

/** Builds the finding for a dependency that only some library entries import. */
const problemFor = (located: Located, name: string, importers: readonly Used[]): Problem => ({
  file: located.file,
  ...positionIn(located, DEPENDENCIES_KEY, name),
  rule: RULE,
  message: `${name} is imported only from ${labelsOf(importers)}, so installing the other entries must not require it. Move it to peerDependencies, mark it optional in peerDependenciesMeta and keep it in devDependencies.`,
});

/**
 * Says how to make an optional peer required, mentioning the stack catalog when the package comes
 * from it.
 */
const requiredPeerAdvice = (fromStack: boolean): string => {
  if (fromStack) {
    return "Make it a required peer by removing it from peerDependenciesMeta; it comes from the stack catalog, so every project that installs this package already has it.";
  }
  return "Make it a required peer by removing it from peerDependenciesMeta when every project that installs this package already has it, or move it to dependencies, which count toward msch.publish.installSize.";
};

/** Keeps the library entries of a package, leaving out its command-line programs. */
const librariesIn = (used: readonly Used[]): readonly Used[] =>
  pipe(
    used,
    Arr.filter(({ entry }) => !isBinEntry(entry)),
  );

/** A package manifest, its location and what each entry imports, the input of the peer checks. */
export interface Peering {
  readonly located: Located;
  readonly manifest: PackageJson;
  readonly used: readonly Used[];
}

/**
 * Reports dependencies that only some library entries import and no program needs, since installing
 * the other entries should not pull them in.
 */
export const optionalPeerProblems = ({ located, manifest, used }: Peering): readonly Problem[] => {
  const libraries = librariesIn(used);
  const bins = pipe(
    used,
    Arr.filter(({ entry }) => isBinEntry(entry)),
  );
  if (libraries.length <= SINGLE) {
    return [];
  }
  return pipe(
    Rec.keys(manifest.dependencies ?? {}),
    Arr.flatMap((name) => {
      const importers = pipe(libraries, Arr.filter(importsPackage(name)));
      const neededByBin = pipe(bins, Arr.some(importsPackage(name)));
      const partial = importers.length > START && importers.length < libraries.length;
      if (!partial || neededByBin) {
        return [];
      }
      return [problemFor(located, name, importers)];
    }),
  );
};

/**
 * Reports optional peers that a program or every library loads at startup, since installing without
 * them breaks those entries.
 */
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
          ...positionIn(located, PEER_META_KEY, name),
          rule: REQUIRED_RULE,
          message: `${name} is an optional peer, but ${labelsOf(importers)} import it at startup, so installing the package without it breaks them. ${requiredPeerAdvice(Arr.contains(stack, name))}`,
        },
      ];
    }),
  );
};
