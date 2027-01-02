import { fetched, githubToken, jsonLookup } from "@r_masseater/msch-workspace/lookup";
import type { npmPublishTimes } from "@r_masseater/msch-workspace/registry-releases";
import { registryRelease } from "@r_masseater/msch-workspace/registry-releases";
import {
  Array as Arr,
  Effect,
  HashMap,
  Match,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  pipe,
} from "effect";
import { HttpClientResponse } from "effect/http";
import type { HttpClient } from "effect/http";
import semver from "semver";

import { commentsByLine } from "./deviation-entries.ts";
import type { DeviationEntry, Deviations, Section } from "./deviation-entries.ts";
import { describeCondition, exitTextOf, parseCondition } from "./exit-condition.ts";
import type { Closed, Declares, ExitCondition, Published } from "./exit-condition.ts";

type LookupError = Effect.Error<ReturnType<typeof npmPublishTimes>>;
type Release = Effect.Success<ReturnType<typeof registryRelease>>;

/** @hime5 msch.met-exits.github-repos-api */
const GITHUB = "https://api.github.com/repos/";

/** @hime5 msch.met-exits.lookup-concurrency */
const LOOKUP_CONCURRENCY = 4;

/** @hime5 msch.met-exits.range-options */
const RANGE_OPTIONS = { includePrerelease: true } as const;

/** @hime5 msch.met-exits.issue */
const Issue = Schema.Struct({ state: Schema.String });

/**
 * @hime5 msch.met-exits.exit-entry
 * @internal
 */
export interface ExitEntry {
  readonly line: number;
  readonly section: Section;
  readonly key: string;
  readonly conditions: readonly ExitCondition[];
}

/**
 * @hime5 msch.met-exits.met-exit
 * @internal
 */
export interface MetExit {
  readonly entry: ExitEntry;
  readonly condition: string;
  readonly outcome: "met" | "unchecked";
}

const releaseOf = (
  condition: Published | Declares,
): Effect.Effect<Release, LookupError, HttpClient.HttpClient> =>
  registryRelease(condition.registry, condition.name);

const declaresMet =
  (release: Release) =>
  (condition: Declares): boolean => {
    const declared = Rec.get(release.latestDependencies, condition.dependency);
    if (condition.relation === "drops") {
      return Option.isNone(declared);
    }
    return Option.exists(declared, (range) => {
      if (semver.validRange(range) === null) {
        return false;
      }
      if (condition.relation === "allows") {
        return semver.intersects(range, condition.range, RANGE_OPTIONS);
      }
      return semver.subset(range, condition.range, RANGE_OPTIONS);
    });
  };

/** @hime5 msch.met-exits.vacant */
const VACANT = 0;

/** @hime5 msch.met-exits.standard-prerelease-channels */
const STANDARD_PRERELEASE_CHANNELS: readonly string[] = ["alpha", "beta", "rc"];

const isStandardPrereleaseChannel = (channel: string | number | undefined): boolean =>
  Predicate.isString(channel) && Arr.contains(STANDARD_PRERELEASE_CHANNELS, channel);

const sameReleaseTuple = (left: semver.SemVer, right: semver.SemVer): boolean =>
  left.major === right.major && left.minor === right.minor && left.patch === right.patch;

const comparatorAcceptsPrerelease = (
  comparator: semver.Comparator,
  version: semver.SemVer,
): boolean => {
  if (
    comparator.semver.prerelease.length === VACANT ||
    !sameReleaseTuple(comparator.semver, version)
  ) {
    return false;
  }
  const [comparatorChannel] = comparator.semver.prerelease;
  const [versionChannel] = version.prerelease;
  if (comparatorChannel === versionChannel) {
    return true;
  }
  if (Predicate.isNumber(comparatorChannel)) {
    return Predicate.isNumber(versionChannel) || isStandardPrereleaseChannel(versionChannel);
  }
  return (
    isStandardPrereleaseChannel(comparatorChannel) && isStandardPrereleaseChannel(versionChannel)
  );
};

/** @internal */
export const satisfiesPublishedRange = (version: string, range: string): boolean => {
  const parsedVersion = semver.parse(version);
  if (parsedVersion === null || semver.validRange(range) === null) {
    return false;
  }
  if (parsedVersion.prerelease.length === VACANT) {
    return semver.satisfies(parsedVersion, range);
  }
  const parsedRange = new semver.Range(range);
  return pipe(
    parsedRange.set,
    Arr.some(
      (comparators) =>
        pipe(
          comparators,
          Arr.every((comparator) => comparator.test(parsedVersion)),
        ) &&
        pipe(
          comparators,
          Arr.some((comparator) => comparatorAcceptsPrerelease(comparator, parsedVersion)),
        ),
    ),
  );
};

/** @internal */
export const isMet =
  (release: Release) =>
  (condition: ExitCondition): boolean =>
    Match.value(condition).pipe(
      Match.discriminatorsExhaustive("kind")({
        unused: () => false,
        closed: () => false,
        published: ({ range }) =>
          pipe(
            release.versions,
            Arr.some((version) => satisfiesPublishedRange(version, range)),
          ),
        declares: declaresMet(release),
      }),
    );

const issueClosed = Effect.fn(function* lookupIssue(condition: Closed) {
  const token = yield* githubToken;
  const issue = yield* fetched(
    jsonLookup({
      url: `${GITHUB}${condition.owner}/${condition.repo}/issues/${String(condition.number)}`,
      token,
    }),
  ).pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(Issue)));
  return issue.state === "closed";
});

const conditionMet = (
  condition: ExitCondition,
): Effect.Effect<boolean, LookupError, HttpClient.HttpClient> =>
  Match.value(condition).pipe(
    Match.discriminatorsExhaustive("kind")({
      unused: () => Effect.succeed(false),
      closed: issueClosed,
      published: (published) =>
        Effect.map(releaseOf(published), (release) => isMet(release)(published)),
      declares: (declares) =>
        Effect.map(releaseOf(declares), (release) => isMet(release)(declares)),
    }),
  );

/** @internal */
export const exitEntries = (deviations: Deviations): readonly ExitEntry[] => {
  const comments = commentsByLine(deviations.comments);
  const entryOf = ({ line, section, key }: DeviationEntry): readonly ExitEntry[] =>
    pipe(
      HashMap.get(comments, line),
      Option.flatMap(({ text }) => exitTextOf(text)),
      Option.flatMap(parseCondition),
      Option.map((conditions): ExitEntry => ({ line, section, key, conditions })),
      Option.toArray,
    );
  return pipe(deviations.entries, Arr.flatMap(entryOf));
};

const metOf = (
  entry: ExitEntry,
  condition: ExitCondition,
): Effect.Effect<Option.Option<MetExit>, never, HttpClient.HttpClient> => {
  const described = describeCondition(condition);
  return conditionMet(condition).pipe(
    Effect.match({
      onSuccess: (met) =>
        Option.liftPredicate({ entry, condition: described, outcome: "met" } as const, () => met),
      onFailure: (error) =>
        Option.some({
          entry,
          condition: `${described} (${String(error)})`,
          outcome: "unchecked",
        } as const),
    }),
  );
};

/** @internal */
export const metExits = Effect.fn(function* metExits(entries: readonly ExitEntry[]) {
  const checksOf = (entry: ExitEntry): readonly ReturnType<typeof metOf>[] =>
    pipe(
      entry.conditions,
      Arr.map((condition) => metOf(entry, condition)),
    );
  const checks = pipe(entries, Arr.flatMap(checksOf));
  const results = yield* Effect.all(checks, { concurrency: LOOKUP_CONCURRENCY });
  return Arr.getSomes(results);
});
