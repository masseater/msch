import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { optionalPeerNames } from "@r_masseater/pnpm-files";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import { isMap, isPair, isScalar, parseDocument } from "yaml";

import { MINIMUM, RULE, SUPPORTED, admitsOld } from "./node-minimum.ts";

type Listed = Parameters<typeof scanText>[0][number];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.engines-problems.engines-key */
const ENGINES_KEY = "engines";

/** @hime5 msch.engines-problems.start */
const START = 0;

/** @hime5 msch.node-version.found */
export interface Found {
  readonly entry: Listed;
  readonly source: string;
  readonly index: number;
}

export const problemAt = ({ entry, source, index }: Found, message: string): Problem =>
  problemAtIndex(RULE)(entry.file, source)(index, message);

const enginesOffset = (source: string): number => {
  const { contents } = parseDocument(source);
  if (!isMap(contents)) {
    return START;
  }
  return pipe(
    contents.items,
    Arr.findFirst((item) => isPair(item) && isScalar(item.key) && item.key.value === ENGINES_KEY),
    Option.flatMap((pair) => Option.liftPredicate(pair.key, isScalar)),
    Option.flatMap((key) => Option.fromNullishOr(key.range)),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => START),
  );
};

const unstatedProblem = (entry: Listed, source: string): Problem =>
  problemAt(
    { entry, source, index: START },
    `${SUPPORTED} This package is published without engines.node, so its users cannot tell. Set engines.node to ">=${String(MINIMUM)}".`,
  );

const rangeProblem =
  (entry: Listed, source: string) =>
  (range: string): Problem =>
    problemAt(
      { entry, source, index: enginesOffset(source) },
      `${SUPPORTED} engines.node is "${range}", which admits an older one. Set it to ">=${String(MINIMUM)}".`,
    );

const isPublished = (manifest: PackageJson): boolean =>
  manifest.private !== true && Predicate.isNotUndefined(manifest.publishConfig);

const rangeOf = (manifest: PackageJson): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(manifest.engines),
    Option.flatMap(({ node }) => Option.fromUndefinedOr(node)),
  );

export const manifestProblems = (entry: Listed, source: string): readonly Problem[] => {
  const manifest = decodePackageJson(source);
  if (Option.isNone(manifest)) {
    return [];
  }
  const range = rangeOf(manifest.value);
  if (Option.isNone(range) && isPublished(manifest.value)) {
    return [unstatedProblem(entry, source)];
  }
  return pipe(
    range,
    Option.filter(admitsOld),
    Option.map(rangeProblem(entry, source)),
    Option.toArray,
  );
};
