import { DEVIATION_SECTION } from "@r_masseater/msch-vocabulary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { workspaceManifest } from "@r_masseater/msch-workspace/workspace";
import type { lockedGraph } from "@r_masseater/pnpm-files/pnpm";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { workspaceDeviations } from "#/check-upstream-exits/index.ts";

type LockedNode = Option.Option.Value<Effect.Success<ReturnType<typeof lockedGraph>>>[number];

/** @hime5 msch.override-resolution.verdict-schema */
export const VerdictSchema = Schema.Enum({
  unused: "unused",
  keep: "keep",
  verify: "verify",
} as const);

/** @hime5 msch.override-resolution.package-change-schema */
const PackageChangeSchema = Schema.Struct({
  name: Schema.String,
  before: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
});

/** @hime5 msch.override-resolution.override-report-schema */
const OverrideReportSchema = Schema.Struct({
  key: Schema.String,
  verdict: VerdictSchema,
  changes: Schema.Array(PackageChangeSchema),
  peerContextsChanged: Schema.Boolean,
  relinked: Schema.Array(Schema.String),
  splits: Schema.Array(Schema.String),
  peerIssues: Schema.Array(Schema.String),
  advisories: Schema.Array(Schema.String),
});

export type OverrideReport = typeof OverrideReportSchema.Type;

type PackageChange = typeof PackageChangeSchema.Type;

/** @hime5 msch.override-resolution.peer-parent-schema */
const PeerParentSchema = Schema.Struct({ name: Schema.String, version: Schema.String });

/** @hime5 msch.override-resolution.peer-issue-schema */
const PeerIssueSchema = Schema.Struct({
  parents: Schema.Array(PeerParentSchema),
  wantedRange: Schema.String,
  foundVersion: Schema.optionalKey(Schema.String),
});

type PeerIssue = typeof PeerIssueSchema.Type;

/** @hime5 msch.override-resolution.project-peer-issues-schema */
const ProjectPeerIssuesSchema = Schema.Struct({
  bad: Schema.Record(Schema.String, Schema.Array(PeerIssueSchema)),
  missing: Schema.Record(Schema.String, Schema.Array(PeerIssueSchema)),
  conflicts: Schema.Array(Schema.String),
});

type ProjectPeerIssues = typeof ProjectPeerIssuesSchema.Type;

/** @hime5 msch.override-resolution.peer-issues-log */
const PeerIssuesLog = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.Literal("pnpm:peer-dependency-issues"),
    issuesByProjects: Schema.Record(Schema.String, ProjectPeerIssuesSchema),
  }),
);

/** @hime5 msch.override-resolution.findings */
export interface Findings {
  readonly peerIssues: readonly string[];
  readonly advisories: readonly string[];
}

/** @hime5 msch.override-resolution.resolution */
export interface Resolution extends Findings {
  readonly versions: Readonly<Record<string, readonly string[]>>;
  readonly snapshots: readonly string[];
  readonly links: Readonly<Record<string, readonly string[]>>;
  readonly direct: Readonly<Record<string, readonly string[]>>;
}

/** @hime5 msch.override-resolution.advisory-schema */
const AdvisorySchema = Schema.Struct({
  module_name: Schema.String,
  github_advisory_id: Schema.String,
});

/** @hime5 msch.override-resolution.audit-report */
const AuditReport = Schema.fromJsonString(
  Schema.Struct({ advisories: Schema.Record(Schema.String, AdvisorySchema) }),
);

/** @hime5 msch.override-resolution.audit-failure */
const AuditFailure = Schema.fromJsonString(
  Schema.Struct({ error: Schema.Struct({ message: Schema.String }) }),
);

/** @hime5 msch.override-resolution.resolution-failure */
const ResolutionFailure = Schema.fromJsonString(
  Schema.Struct({
    level: Schema.Literal("error"),
    err: Schema.Struct({ message: Schema.String }),
  }),
);

/** @hime5 msch.override-resolution.scope-prefix */
const SCOPE_PREFIX = "@";

/** @hime5 msch.override-resolution.name-start */
const NAME_START = 0;

/** @hime5 msch.override-resolution.separator-length */
const SEPARATOR_LENGTH = 1;

/** @hime5 msch.override-resolution.peer-context-start */
const PEER_CONTEXT_START = "(";

const sorted = (values: readonly string[]): readonly string[] =>
  Arr.sort(Arr.dedupe(values), Order.String);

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

export const peerIssuesIn = (output: string): readonly string[] =>
  sorted(
    pipe(
      Str.split(output, "\n"),
      Arr.map((line) => Schema.decodeOption(PeerIssuesLog)(line)),
      Arr.getSomes,
      Arr.flatMap((log) => pipe(Rec.toEntries(log.issuesByProjects), Arr.flatMap(issuesOfProject))),
    ),
  );

export const advisoriesIn = (output: string): Option.Option<readonly string[]> =>
  pipe(
    Schema.decodeOption(AuditReport)(output),
    Option.map((report) =>
      sorted(
        pipe(
          Rec.values(report.advisories),
          Arr.map((advisory) => `${advisory.module_name} ${advisory.github_advisory_id}`),
        ),
      ),
    ),
  );

const lastLineOf = (output: string): string =>
  pipe(
    Str.split(output, "\n"),
    Arr.filter(Str.isNonEmpty),
    Arr.last,
    Option.getOrElse(() => ""),
  );

export const auditFailureIn = (output: string): string =>
  pipe(
    Schema.decodeOption(AuditFailure)(output),
    Option.match({ onNone: () => lastLineOf(output), onSome: ({ error }) => error.message }),
  );

export const resolutionFailureIn = (output: string): string =>
  pipe(
    Str.split(output, "\n"),
    Arr.map((line) => Schema.decodeOption(ResolutionFailure)(line)),
    Arr.getSomes,
    Arr.last,
    Option.match({ onNone: () => lastLineOf(output), onSome: ({ err }) => err.message }),
  );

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

const withoutPeerContext = (version: string): string =>
  Option.match(Str.indexOf(PEER_CONTEXT_START)(version), {
    onNone: () => version,
    onSome: (start) => Str.slice(NAME_START, start)(version),
  });

const packageOf = (key: string): Option.Option<readonly [string, string]> =>
  Option.map(separatorOf(key), (separator) => [
    Str.slice(NAME_START, separator)(key),
    withoutPeerContext(Str.slice(separator + SEPARATOR_LENGTH)(key)),
  ]);

const versionsByName = (
  packages: readonly (readonly [string, string])[],
): Readonly<Record<string, readonly string[]>> =>
  Rec.map(
    Arr.groupBy(packages, ([name]) => name),
    (entries) =>
      sorted(
        pipe(
          entries,
          Arr.map(([, version]) => version),
        ),
      ),
  );

const isPackageNode = (node: LockedNode): boolean => Option.isSome(packageOf(node.id));

export const resolutionOf =
  (findings: Findings) =>
  (nodes: readonly LockedNode[]): Resolution => {
    const packageNodes = pipe(nodes, Arr.filter(isPackageNode));
    const importers = pipe(nodes, Arr.filter(Predicate.not(isPackageNode)));
    const depPaths = pipe(
      packageNodes,
      Arr.map((node) => node.id),
    );
    const directPaths = pipe(
      importers,
      Arr.flatMap((node) => node.dependencies),
    );
    const links = Rec.fromEntries(
      pipe(
        packageNodes,
        Arr.map((node) => [node.id, sorted(node.dependencies)] as const),
      ),
    );
    return {
      ...findings,
      versions: versionsByName(pipe(depPaths, Arr.map(packageOf), Arr.getSomes)),
      snapshots: sorted(depPaths),
      links,
      direct: versionsByName(pipe(directPaths, Arr.map(packageOf), Arr.getSomes)),
    };
  };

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

const growsThePackageSet = (change: PackageChange): boolean =>
  change.after.length > change.before.length;

const linksOf = (resolution: Resolution, dependent: string): readonly string[] =>
  resolution.links[dependent] ?? [];

const relinkedBetween = (baseline: Resolution, candidate: Resolution): readonly string[] =>
  pipe(
    sorted([...Rec.keys(baseline.links), ...Rec.keys(candidate.links)]),
    Arr.filter(
      (dependent) =>
        Arr.join(linksOf(baseline, dependent), " ") !==
        Arr.join(linksOf(candidate, dependent), " "),
    ),
  );

const isSplitFromWorkspaces =
  (candidate: Resolution) =>
  ([name, version]: readonly [string, string]): boolean =>
    pipe(
      Option.fromUndefinedOr(candidate.direct[name]),
      Option.exists((versions) => !Arr.contains(versions, version)),
    );

const splitsBetween =
  (baseline: Resolution, candidate: Resolution) =>
  (dependent: string): readonly string[] =>
    pipe(
      Arr.difference(linksOf(candidate, dependent), linksOf(baseline, dependent)),
      Arr.filter((dependency) =>
        pipe(packageOf(dependency), Option.exists(isSplitFromWorkspaces(candidate))),
      ),
      Arr.map((dependency) => `${dependent} -> ${dependency}`),
    );

const needsTheOverride = (
  found: Pick<OverrideReport, "changes" | "splits" | "peerIssues" | "advisories">,
): boolean =>
  pipe(
    found.changes,
    Arr.some((change) => growsThePackageSet(change)),
  ) ||
  Arr.isReadonlyArrayNonEmpty(found.splits) ||
  Arr.isReadonlyArrayNonEmpty(found.peerIssues) ||
  Arr.isReadonlyArrayNonEmpty(found.advisories);

const differenceBetween = (
  baseline: Resolution,
  candidate: Resolution,
): Omit<OverrideReport, "key" | "verdict"> => {
  const relinked = relinkedBetween(baseline, candidate);
  return {
    changes: changesBetween(baseline, candidate),
    peerContextsChanged: Arr.join(baseline.snapshots, " ") !== Arr.join(candidate.snapshots, " "),
    relinked,
    splits: pipe(relinked, Arr.flatMap(splitsBetween(baseline, candidate))),
    peerIssues: Arr.difference(candidate.peerIssues, baseline.peerIssues),
    advisories: Arr.difference(candidate.advisories, baseline.advisories),
  };
};

const changesNothing = (
  found: Pick<OverrideReport, "changes" | "peerContextsChanged" | "relinked">,
): boolean =>
  !Arr.isReadonlyArrayNonEmpty(found.changes) &&
  !found.peerContextsChanged &&
  !Arr.isReadonlyArrayNonEmpty(found.relinked);

export const judge =
  (baseline: Resolution) =>
  (key: string, candidate: Resolution): OverrideReport => {
    const found = { key, ...differenceBetween(baseline, candidate) };
    if (changesNothing(found)) {
      return { ...found, verdict: VerdictSchema.enums.unused };
    }
    if (needsTheOverride(found)) {
      return { ...found, verdict: VerdictSchema.enums.keep };
    }
    return { ...found, verdict: VerdictSchema.enums.verify };
  };

/** @hime5 msch.override-resolution.baseline-probe */
export const BASELINE_PROBE = "msch-baseline-probe";

/** @hime5 msch.override-resolution.removed-dependency */
const REMOVED_DEPENDENCY = "-";

/** @hime5 msch.override-resolution.file-start */
const FILE_START = 0;

/** @hime5 msch.override-resolution.overrides */
export type Overrides = Readonly<Record<string, string>>;

export const workspaceOverrides = Effect.fn(function* workspaceOverrides(root: string) {
  const manifest = yield* workspaceManifest(root);
  return pipe(
    manifest,
    Option.flatMap((found) => Option.fromUndefinedOr(found.overrides)),
    Option.getOrElse((): Overrides => ({})),
  );
});

/** @hime5 msch.override-resolution.override-key */
export interface OverrideKey {
  readonly key: string;
  readonly line: number;
  readonly column: number;
}

export const overrideKeysOf =
  (source: string) =>
  (overrides: Overrides): readonly OverrideKey[] => {
    const at = positionOf(source);
    const written = pipe(
      workspaceDeviations(source).entries,
      Arr.filter(({ section }) => section === DEVIATION_SECTION.overrides),
    );
    return pipe(
      Rec.keys(overrides),
      Arr.map((key) => {
        const index = pipe(
          written,
          Arr.findFirst((entry) => entry.key === key),
          Option.match({ onNone: () => FILE_START, onSome: (entry) => entry.index }),
        );
        const { line, column } = at(index);
        return { key, line, column };
      }),
    );
  };

export const withoutOverride =
  (key: string) =>
  (overrides: Overrides): Overrides =>
    Rec.remove(overrides, key);

export const withBaselineProbe = (overrides: Overrides): Overrides => ({
  ...overrides,
  [BASELINE_PROBE]: REMOVED_DEPENDENCY,
});
