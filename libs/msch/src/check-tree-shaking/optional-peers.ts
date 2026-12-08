import { optionalPeerNames } from "@r_masseater/node-repo/kestrion";
import type { PackageJson } from "@r_masseater/node-repo/kestrion";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { isBinEntry } from "#/package/index.ts";
import { positionOf } from "#/text-position.ts";

import { stackPackagesOf } from "./manifest.ts";
import type { Used } from "./usage.ts";

/** @hime5 msch.optional-peers.rule */
const RULE: RuleName = "optional-peer";

/** @hime5 msch.optional-peers.required-rule */
const REQUIRED_RULE: RuleName = "required-peer";

/** @hime5 msch.optional-peers.start */
const START = 0;

/** @hime5 msch.optional-peers.single */
const SINGLE = 1;

/** @hime5 msch.optional-peers.dependencies-key */
const DEPENDENCIES_KEY = '"dependencies"';

/** @hime5 msch.optional-peers.peer-meta-key */
const PEER_META_KEY = '"peerDependenciesMeta"';

/** @hime5 msch.optional-peers.located */
export interface Located {
  readonly file: string;
  readonly source: string;
}

const importsPackage =
  (name: string) =>
  ({ packages }: Used): boolean =>
    Arr.contains(packages, name);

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

const problemFor = (located: Located, name: string, importers: readonly Used[]): Problem => ({
  file: located.file,
  ...positionIn(located, DEPENDENCIES_KEY, name),
  rule: RULE,
  message: `${name} is imported only from ${labelsOf(importers)}, so installing the other entries must not require it. Move it to peerDependencies, mark it optional in peerDependenciesMeta and keep it in devDependencies.`,
});

const requiredPeerAdvice = (fromStack: boolean): string => {
  if (fromStack) {
    return "Make it a required peer by removing it from peerDependenciesMeta; it comes from the stack catalog, so every project that installs this package already has it.";
  }
  return "Make it a required peer by removing it from peerDependenciesMeta when every project that installs this package already has it, or move it to dependencies, which count toward msch.publish.installSize.";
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
