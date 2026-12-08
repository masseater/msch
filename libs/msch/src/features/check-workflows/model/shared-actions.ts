import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { SELF_REPOSITORY } from "#/shared/config/index.ts";

/**
 * Commit of the ecosystems repository that shared actions and workflows are pinned to.
 * @hime5 msch.shared-actions.ref
 */
export const ACTIONS_REF = "aa2ce3cb6cd98b40a55964761d5648caa7380d13";

/**
 * Path in the ecosystems repository under which shared actions and reusable workflows live.
 * @hime5 msch.shared-actions.repository
 */
const REPOSITORY = `${SELF_REPOSITORY}/.github`;

/** Reference of a shared composite action by name. */
export const actionPath = (name: string): string => `${REPOSITORY}/shared-actions/${name}`;

/** Reference of a reusable workflow by file. */
export const workflowPath = (file: string): string => `${REPOSITORY}/workflows/${file}`;

/**
 * Shared action that prepares the toolchain in a job.
 * @hime5 msch.shared-actions.setup-action
 */
export const SETUP_ACTION = actionPath("setup");

/**
 * Shared action that runs the repository checks.
 * @hime5 msch.shared-actions.verify-action
 */
export const VERIFY_ACTION = actionPath("verify");

/**
 * File of the reusable workflow that keeps CI caches warm, also used to recognize the host
 * repository.
 * @hime5 msch.shared-actions.maintain-workflow-file
 */
export const MAINTAIN_WORKFLOW_FILE = "maintain-caches.yml";

/**
 * Reference of the reusable cache-maintenance workflow.
 * @hime5 msch.shared-actions.maintain-workflow
 */
export const MAINTAIN_WORKFLOW = workflowPath(MAINTAIN_WORKFLOW_FILE);

/**
 * Pattern for the shared-actions or workflows directory of the ecosystems repository.
 * @hime5 msch.shared-actions.kinds
 */
const KINDS = String.raw`${REPOSITORY}/(?:shared-actions|workflows)/`;

/**
 * Matches a uses value that calls a shared action or reusable workflow at some ref.
 * @hime5 msch.shared-actions.actions-use
 */
export const ACTIONS_USE = new RegExp(String.raw`^${KINDS}[^@]+@`, "u");

/** Appends the pinned commit to a shared reference. */
export const pinned = (path: string): string => `${path}@${ACTIONS_REF}`;

/**
 * File of the caller workflow that runs cache maintenance on a schedule.
 * @hime5 msch.shared-actions.cache-workflow
 */
export const CACHE_WORKFLOW = "cache.yml";

/**
 * File of the reusable workflow that reports when all jobs have finished.
 * @hime5 msch.shared-actions.finished-workflow
 */
export const FINISHED_WORKFLOW = "finished.yml";

/**
 * Job condition limiting a run to the repository's default branch.
 * @hime5 msch.shared-actions.default-branch-only
 */
export const DEFAULT_BRANCH_ONLY =
  "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

/**
 * Expression passing the package registry token secret to a reusable workflow.
 * @hime5 msch.shared-actions.registry-access
 */
export const REGISTRY_ACCESS = `\${{ secrets.TAKUMI_GUARD_TOKEN }}`;

/**
 * Generated caller workflow that runs cache maintenance hourly on the default branch.
 * @hime5 msch.shared-actions.cache-workflow-source
 */
export const CACHE_WORKFLOW_SOURCE = Arr.join(
  [
    "name: cache",
    "",
    "on:",
    "  schedule:",
    '    - cron: "47 * * * *"',
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  caches:",
    `    if: ${DEFAULT_BRANCH_ONLY}`,
    "    permissions:",
    "      actions: write",
    "      contents: read",
    `    uses: ${pinned(MAINTAIN_WORKFLOW)}`,
    "    secrets:",
    `      TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    "",
  ],
  "\n",
);

/**
 * Matches a shared reference pinned to a full commit, capturing the reference and the commit.
 * @hime5 msch.shared-actions.pinned-use
 */
const PINNED_USE = new RegExp(String.raw`(?<use>${KINDS}[^@\s]+)@(?<ref>[0-9a-f]{40})`, "gu");

/** Lists the commits that a workflow pins its shared references to. */
export const refsIn = (source: string): readonly string[] =>
  pipe(
    source,
    Str.matchAll(PINNED_USE),
    Arr.fromIterable,
    Arr.flatMap(({ groups }) =>
      pipe(Option.fromNullishOr(groups), Option.flatMap(Rec.get("ref")), Option.toArray),
    ),
  );

/** Strips pinned commits so workflows can be compared regardless of the pin. */
export const withoutRefs = (source: string): string =>
  pipe(source, Str.replaceAll(PINNED_USE, "$<use>"));
