import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";
import { workspaceManifest } from "#/shared/workspace/index.ts";

/**
 * Outcome for an override: nothing changes without it, it is still needed, or a person must check
 * it.
 */
const VerdictSchema = Schema.Literals(["unused", "keep", "verify"]);

/** Versions of one package resolved before and after an override is removed. */
const PackageChangeSchema = Schema.Struct({
  name: Schema.String,
  before: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
});

/**
 * What removing one override does to the install: the verdict, the version changes, peer problems
 * and advisories it brings.
 */
const OverrideReportSchema = Schema.Struct({
  key: Schema.String,
  verdict: VerdictSchema,
  changes: Schema.Array(PackageChangeSchema),
  peerContextsChanged: Schema.Boolean,
  peerIssues: Schema.Array(Schema.String),
  advisories: Schema.Array(Schema.String),
});

/** What removing one override does to the install, with the verdict reached. */
export type OverrideReport = typeof OverrideReportSchema.Type;

/** Versions of one package resolved before and after an override is removed. */
type PackageChange = typeof PackageChangeSchema.Type;

/** Package on the dependency path to a peer problem, as pnpm logs it. */
const PeerParentSchema = Schema.Struct({ name: Schema.String, version: Schema.String });

/**
 * One peer dependency problem pnpm logs: who wants the peer, the range wanted and the version
 * found.
 */
const PeerIssueSchema = Schema.Struct({
  parents: Schema.Array(PeerParentSchema),
  wantedRange: Schema.String,
  foundVersion: Schema.optionalKey(Schema.String),
});

/** One peer dependency problem pnpm logs, with its dependents and the range it wanted. */
type PeerIssue = typeof PeerIssueSchema.Type;

/** Peer problems pnpm logs for one project: unmet ranges, missing peers and conflicts. */
const ProjectPeerIssuesSchema = Schema.Struct({
  bad: Schema.Record(Schema.String, Schema.Array(PeerIssueSchema)),
  missing: Schema.Record(Schema.String, Schema.Array(PeerIssueSchema)),
  conflicts: Schema.Array(Schema.String),
});

/** Unmet, missing and conflicting peers pnpm reports for one project. */
type ProjectPeerIssues = typeof ProjectPeerIssuesSchema.Type;

/** One line of pnpm's ndjson log that carries the peer dependency problems of every project. */
const PeerIssuesLog = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.Literal("pnpm:peer-dependency-issues"),
    issuesByProjects: Schema.Record(Schema.String, ProjectPeerIssuesSchema),
  }),
);

/**
 * Peer problems and security advisories an install produces, compared across installs to judge an
 * override.
 */
export interface Findings {
  readonly peerIssues: readonly string[];
  readonly advisories: readonly string[];
}

/** Everything an install resolved, compared between installs with and without an override. */
export interface Resolution extends Findings {
  readonly versions: Readonly<Record<string, readonly string[]>>;
  readonly snapshots: readonly string[];
}

/** Advisory pnpm audit lists, identified by package and GitHub advisory id. */
const AdvisorySchema = Schema.Struct({
  module_name: Schema.String,
  github_advisory_id: Schema.String,
});

/** JSON output of pnpm audit, read for its advisories. */
const AuditReport = Schema.fromJsonString(
  Schema.Struct({ advisories: Schema.Record(Schema.String, AdvisorySchema) }),
);

/**
 * Character that starts a scoped package name and separates a name from its version in a lockfile
 * key.
 * @hime5 msch.override-resolution.scope-prefix
 */
const SCOPE_PREFIX = "@";

/**
 * Offset where a lockfile key or version begins.
 * @hime5 msch.override-resolution.name-start
 */
const NAME_START = 0;

/**
 * Width of the separator between a package name and its version in a lockfile key.
 * @hime5 msch.override-resolution.separator-length
 */
const SEPARATOR_LENGTH = 1;

/**
 * Character that opens the peer suffix pnpm appends to a resolved version.
 * @hime5 msch.override-resolution.peer-context-start
 */
const PEER_CONTEXT_START = "(";

/** Removes duplicates and orders strings, so two installs compare independently of order. */
const sorted = (values: readonly string[]): readonly string[] =>
  Arr.sort(Arr.dedupe(values), Order.String);

/**
 * Writes each peer problem of one peer as a line naming the project, the dependent, the range
 * wanted and the version found.
 */
const describeIssue =
  (project: string, kind: string) =>
  ([peer, issues]: readonly [string, readonly PeerIssue[]]): readonly string[] =>
    pipe(
      issues,
      Arr.map((issue) => {
        const dependent = Option.match(Arr.last(issue.parents), {
          onNone: () => project,
          onSome: (parent) => `${parent.name}@${parent.version}`,
        });
        const found = Option.getOrElse(Option.fromUndefinedOr(issue.foundVersion), () => "none");
        return `${project}: ${kind} peer ${peer}@${issue.wantedRange} of ${dependent}, found ${found}`;
      }),
    );

/** Writes every unmet, missing and conflicting peer of one project as lines. */
const issuesOfProject = ([project, issues]: readonly [
  string,
  ProjectPeerIssues,
]): readonly string[] => [
  ...pipe(Rec.toEntries(issues.bad), Arr.flatMap(describeIssue(project, "unmet"))),
  ...pipe(Rec.toEntries(issues.missing), Arr.flatMap(describeIssue(project, "missing"))),
  ...pipe(
    issues.conflicts,
    Arr.map((peer) => `${project}: conflicting peer ${peer}`),
  ),
];

/** Collects the peer dependency problems from pnpm's ndjson output. */
export const peerIssuesIn = (output: string): readonly string[] =>
  sorted(
    pipe(
      Str.split(output, "\n"),
      Arr.map((line) => Schema.decodeOption(PeerIssuesLog)(line)),
      Arr.getSomes,
      Arr.flatMap((log) => pipe(Rec.toEntries(log.issuesByProjects), Arr.flatMap(issuesOfProject))),
    ),
  );

/** Lists the advisories in pnpm audit output by package and advisory id. */
export const advisoriesIn = (output: string): readonly string[] =>
  Option.match(Schema.decodeOption(AuditReport)(output), {
    onNone: () => [],
    onSome: (report) =>
      sorted(
        pipe(
          Rec.values(report.advisories),
          Arr.map((advisory) => `${advisory.module_name} ${advisory.github_advisory_id}`),
        ),
      ),
  });

/** Finds where the name ends in a lockfile key, skipping the at sign of a scope. */
const separatorOf = (key: string): Option.Option<number> => {
  if (!Str.startsWith(SCOPE_PREFIX)(key)) {
    return Str.indexOf(SCOPE_PREFIX)(key);
  }
  return pipe(
    Str.slice(SEPARATOR_LENGTH)(key),
    Str.indexOf(SCOPE_PREFIX),
    Option.map((index) => index + SEPARATOR_LENGTH),
  );
};

/** Drops the peer suffix pnpm appends to a resolved version. */
const withoutPeerContext = (version: string): string =>
  Option.match(Str.indexOf(PEER_CONTEXT_START)(version), {
    onNone: () => version,
    onSome: (start) => Str.slice(NAME_START, start)(version),
  });

/** Splits a lockfile key into its package name and plain version. */
const packageOf = (key: string): Option.Option<readonly [string, string]> =>
  Option.map(separatorOf(key), (separator) => [
    Str.slice(NAME_START, separator)(key),
    withoutPeerContext(Str.slice(separator + SEPARATOR_LENGTH)(key)),
  ]);

/**
 * Builds what an install resolved from its lockfile keys and its findings, grouping versions by
 * package.
 */
export const resolutionOf =
  (findings: Findings) =>
  (depPaths: readonly string[]): Resolution => {
    const packages = Arr.getSomes(
      pipe(
        depPaths,
        Arr.map((key) => packageOf(key)),
      ),
    );
    const versions = Rec.map(
      Arr.groupBy(packages, ([name]) => name),
      (entries) =>
        sorted(
          pipe(
            entries,
            Arr.map(([, version]) => version),
          ),
        ),
    );
    return { ...findings, versions, snapshots: sorted(depPaths) };
  };

/** Lists the packages whose resolved versions differ between two installs. */
const changesBetween = (baseline: Resolution, candidate: Resolution): readonly PackageChange[] =>
  pipe(
    sorted([...Rec.keys(baseline.versions), ...Rec.keys(candidate.versions)]),
    Arr.map((name) => ({
      name,
      before: baseline.versions[name] ?? [],
      after: candidate.versions[name] ?? [],
    })),
    Arr.filter((change) => Arr.join(change.before, " ") !== Arr.join(change.after, " ")),
  );

/** Tells whether removing the override makes a package resolve to more versions than before. */
const growsThePackageSet = (change: PackageChange): boolean =>
  change.after.length > change.before.length;

/**
 * Tells whether removing the override duplicates a package or brings new peer problems or
 * advisories.
 */
const needsTheOverride = (
  found: Pick<OverrideReport, "changes" | "peerIssues" | "advisories">,
): boolean =>
  pipe(
    found.changes,
    Arr.some((change) => growsThePackageSet(change)),
  ) ||
  Arr.isReadonlyArrayNonEmpty(found.peerIssues) ||
  Arr.isReadonlyArrayNonEmpty(found.advisories);

/**
 * Decides whether an override is unused, still needed or needs a person to check, by comparing the
 * install without it to the baseline.
 */
export const judge =
  (baseline: Resolution) =>
  (key: string, candidate: Resolution): OverrideReport => {
    const changes = changesBetween(baseline, candidate);
    const peerIssues = Arr.difference(candidate.peerIssues, baseline.peerIssues);
    const advisories = Arr.difference(candidate.advisories, baseline.advisories);
    const peerContextsChanged =
      Arr.join(baseline.snapshots, " ") !== Arr.join(candidate.snapshots, " ");
    const found = { key, changes, peerContextsChanged, peerIssues, advisories };
    if (!Arr.isReadonlyArrayNonEmpty(changes) && !peerContextsChanged) {
      return { ...found, verdict: "unused" };
    }
    if (needsTheOverride(found)) {
      return { ...found, verdict: "keep" };
    }
    return { ...found, verdict: "verify" };
  };

/**
 * Package name of a dummy override that forces a fresh resolution without changing the graph,
 * giving the baseline to compare against.
 * @hime5 msch.override-resolution.baseline-probe
 */
export const BASELINE_PROBE = "msch-baseline-probe";

/**
 * pnpm override value that removes a dependency, so the probe package never gets installed.
 * @hime5 msch.override-resolution.removed-dependency
 */
const REMOVED_DEPENDENCY = "-";

/**
 * Characters that may wrap an override key in the workspace YAML.
 * @hime5 msch.override-resolution.quotes
 */
const QUOTES = ['"', "'"];

/**
 * Step back to the character just before a found key.
 * @hime5 msch.override-resolution.previous
 */
const PREVIOUS = 1;

/** pnpm overrides, from package selector to forced version. */
export type Overrides = Readonly<Record<string, string>>;

/** Reads the overrides of the workspace settings, empty when there are none. */
export const workspaceOverrides = Effect.fn("workspaceOverrides")(function* workspaceOverrides(
  root: string,
) {
  const manifest = yield* workspaceManifest(root);
  return pipe(
    manifest,
    Option.flatMap((found) => Option.fromUndefinedOr(found.overrides)),
    Option.getOrElse((): Overrides => ({})),
  );
});

/** Override selector and where it is written, so a finding can point at it. */
export interface OverrideKey {
  readonly key: string;
  readonly line: number;
  readonly column: number;
}

/** Moves a key's offset back onto its opening quote when it is quoted. */
const keyStart =
  (source: string) =>
  (index: number): number => {
    const before = Str.slice(index - PREVIOUS, index)(source);
    return index - Number(Arr.contains(QUOTES, before)) * PREVIOUS;
  };

/** Locates each override in the workspace settings text. */
export const overrideKeysOf =
  (source: string) =>
  (overrides: Overrides): readonly OverrideKey[] => {
    const at = positionOf(source);
    return pipe(
      Rec.keys(overrides),
      Arr.flatMap((key) =>
        pipe(
          Str.indexOf(key)(source),
          Option.map((index) => ({ key, ...at(keyStart(source)(index)) })),
          Option.toArray,
        ),
      ),
    );
  };

/** Overrides with one entry taken out, to install without it. */
export const withoutOverride =
  (key: string) =>
  (overrides: Overrides): Overrides =>
    Rec.remove(overrides, key);

/** Overrides with the dummy probe added, to install a baseline that resolves afresh. */
export const withBaselineProbe = (overrides: Overrides): Overrides => ({
  ...overrides,
  [BASELINE_PROBE]: REMOVED_DEPENDENCY,
});
