import type { optionalPeerNames } from "@r_masseater/kestrion";
import { decodePackageJson } from "@r_masseater/kestrion/npm";
import type { scanText } from "@r_masseater/msch-workspace/scanned-files";
import { problemAtIndex } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Option, Predicate, String as Str, pipe } from "effect";

import { MINIMUM, RULE, SUPPORTED, admitsOld } from "./node-minimum.ts";

type Listed = Parameters<typeof scanText>[0][number];

type PackageJson = Parameters<typeof optionalPeerNames>[0];
type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.engines-problems.engines-key */
const ENGINES_KEY = '"engines"';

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

const offsetOf = (source: string, text: string): number =>
  pipe(
    Str.indexOf(text)(source),
    Option.getOrElse(() => START),
  );

const unstatedProblem = (entry: Listed, source: string): Problem =>
  problemAt(
    { entry, source, index: START },
    `${SUPPORTED} This package is published without engines.node, so its users cannot tell. Set engines.node to ">=${String(MINIMUM)}".`,
  );

const rangeProblem =
  (entry: Listed, source: string) =>
  (range: string): Problem =>
    problemAt(
      { entry, source, index: offsetOf(source, ENGINES_KEY) },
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
