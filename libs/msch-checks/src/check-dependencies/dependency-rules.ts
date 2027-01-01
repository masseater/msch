import { PACKAGE_JSON_FILE, DEPENDENCY_SECTION } from "@r_masseater/glossary";
import type { mergeOutcomes } from "@r_masseater/vpa";
import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
  Function as Fn,
} from "effect";
import { minimatch } from "minimatch";
import { intersects, valid, validRange } from "semver";

import type { Dependency } from "./declared-dependencies.ts";
import type { AllowedDependencies, DependencyRules } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 msch.dependency-rules.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 msch.dependency-rules.single */
const SINGLE = 1;

const bannedBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Finding[] => {
    const isBanned = (name: string): boolean =>
      pipe(
        globs,
        Arr.some((glob) => minimatch(name, glob)),
      );
    return pipe(
      dependencies,
      Arr.filter((dependency) => isBanned(dependency.name)),
      Arr.map((dependency): Finding => ({
        rule: "banned",
        file: dependency.manifest,
        message: `${dependency.field}.${dependency.name} is banned: ${reason}`,
      })),
    );
  };

const matchesAny =
  (globs: readonly string[]) =>
  (value: string): boolean =>
    pipe(
      globs,
      Arr.some((glob) => minimatch(value, glob)),
    );

/** @hime5 msch.dependency-rules.current-directory */
const CURRENT_DIRECTORY = "./";

const manifestPattern = (glob: string): string => {
  const pattern = `${glob}/${PACKAGE_JSON_FILE}`;
  if (Str.startsWith(CURRENT_DIRECTORY)(pattern)) {
    return Str.slice(CURRENT_DIRECTORY.length)(pattern);
  }
  return pattern;
};

const inWorkspace =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    pipe(
      globs,
      Arr.some((glob) => minimatch(dependency.manifest, manifestPattern(glob))),
    );

const inFields =
  (fields: AllowedDependencies["fields"]) =>
  (dependency: Dependency): boolean =>
    pipe(
      Option.fromNullishOr(fields),
      Option.match({
        onNone: () => true,
        onSome: (names) => Arr.contains(names, dependency.field),
      }),
    );

const allowedBy =
  (dependency: Dependency) =>
  ({ workspaces, dependencies, fields }: AllowedDependencies): boolean =>
    inWorkspace(workspaces)(dependency) &&
    matchesAny(dependencies)(dependency.name) &&
    inFields(fields)(dependency);

const isAllowed =
  (rules: DependencyRules) =>
  (dependency: Dependency): boolean =>
    pipe(Rec.values(rules.allowed ?? {}), Arr.some(allowedBy(dependency)));

const bannedProblems = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Finding[] => {
  const allowed = isAllowed(rules);
  const checked = pipe(dependencies, Arr.filter(Predicate.not(allowed)));
  return pipe(Rec.toEntries(rules.banned ?? {}), Arr.flatMap(bannedBy(checked)));
};

/** @internal */
export const bannedDependencies = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Dependency[] => {
  const isBanned = matchesAny(pipe(Rec.values(rules.banned ?? {}), Arr.flatten));
  const allowed = isAllowed(rules);
  return pipe(
    dependencies,
    Arr.filter((dependency) => isBanned(dependency.name) && !allowed(dependency)),
  );
};

const inWorkspaces =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    dependency.field === DEPENDENCY_SECTION.dependencies && inWorkspace(globs)(dependency);

const exactGlobs = (rules: DependencyRules): readonly string[] =>
  pipe(Rec.values(rules.exactDependencies ?? {}), Arr.flatten);

const notExactBy =
  (dependencies: readonly Dependency[]) =>
  ([reason, globs]: readonly [string, readonly string[]]): readonly Finding[] =>
    pipe(
      dependencies,
      Arr.filter(inWorkspaces(globs)),
      Arr.filter((dependency) => valid(dependency.specifier) === null),
      Arr.map((dependency): Finding => ({
        rule: "exact-dependencies",
        file: dependency.manifest,
        message: `dependencies.${dependency.name} must be an exact version: ${reason}`,
      })),
    );

const exactProblems = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Finding[] =>
  pipe(Rec.toEntries(rules.exactDependencies ?? {}), Arr.flatMap(notExactBy(dependencies)));

const groupByName = (dependencies: readonly Dependency[]): readonly (readonly Dependency[])[] =>
  Rec.values(Arr.groupBy(dependencies, ({ name }) => name));

const describe = (dependency: Dependency): string =>
  `${dependency.manifest} ${dependency.field} ${dependency.specifier}`;

const groupFindings =
  (rule: string, problem: string) =>
  (group: readonly Dependency[]): readonly Finding[] =>
    pipe(
      group,
      Arr.map((dependency): Finding => ({
        rule,
        file: dependency.manifest,
        message: `${dependency.field}.${dependency.name} is ${dependency.specifier}, and ${problem}: ${pipe(
          group,
          Arr.filter((other) => other !== dependency),
          Arr.map(describe),
          Arr.join(", "),
        )}`,
      })),
    );

const mismatchProblems = (dependencies: readonly Dependency[]): readonly Finding[] =>
  pipe(
    groupByName(dependencies),
    Arr.filter(
      (group) =>
        new Set(
          pipe(
            group,
            Arr.map(({ specifier }) => specifier),
          ),
        ).size > SINGLE,
    ),
    Arr.flatMap(groupFindings("same-specifier", "other workspaces give another specifier")),
  );

const isDisjoint = (ranges: readonly Dependency[]): boolean =>
  pipe(
    ranges,
    Arr.some((left) =>
      pipe(
        ranges,
        Arr.some((right) => !intersects(left.specifier, right.specifier)),
      ),
    ),
  );

const disjointRangeProblems = (peers: readonly Dependency[]): readonly Finding[] =>
  pipe(
    groupByName(peers),
    Arr.map((group) =>
      pipe(
        group,
        Arr.filter(({ specifier }) => validRange(specifier) !== null),
      ),
    ),
    Arr.filter(isDisjoint),
    Arr.flatMap(groupFindings("peer-ranges", "the peer ranges do not intersect with")),
  );

const isPeer = ({ field }: Dependency): boolean => field === "peerDependencies";

const versionProblems = (pinned: readonly Dependency[]): readonly Finding[] => {
  const others = pipe(pinned, Arr.filter(Predicate.not(isPeer)));
  const peers = pipe(pinned, Arr.filter(isPeer));
  return [...mismatchProblems(others), ...disjointRangeProblems(peers)];
};

const comparedDependencies = (
  rules: DependencyRules,
  dependencies: readonly Dependency[],
): readonly Dependency[] => {
  const isExact = inWorkspaces(exactGlobs(rules));
  return pipe(
    dependencies,
    Arr.filter(({ specifier }) => !Str.startsWith("workspace:")(specifier)),
    Arr.filter(Predicate.not(isExact)),
  );
};

/** @stability experimental */
export const checkDependencies: {
  (dependencies: readonly Dependency[]): (rules: DependencyRules) => readonly Finding[];
  (rules: DependencyRules, dependencies: readonly Dependency[]): readonly Finding[];
} = Fn.dual(
  DATA_FIRST_ARITY,
  (rules: DependencyRules, dependencies: readonly Dependency[]): readonly Finding[] => [
    ...bannedProblems(rules, dependencies),
    ...exactProblems(rules, dependencies),
    ...versionProblems(comparedDependencies(rules, dependencies)),
  ],
);
