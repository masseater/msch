import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { SELF_REPOSITORY } from "#/shared/config/index.ts";

/** @hime5 msch.shared-actions.ref Commit of the ecosystems repository that shared actions and workflows are pinned to. */
export const ACTIONS_REF = "aa2ce3cb6cd98b40a55964761d5648caa7380d13";

/** @hime5 msch.shared-actions.repository Path in the ecosystems repository under which shared actions and reusable workflows live. */
const REPOSITORY = `${SELF_REPOSITORY}/.github`;

export const actionPath = (name: string): string => `${REPOSITORY}/shared-actions/${name}`;

export const workflowPath = (file: string): string => `${REPOSITORY}/workflows/${file}`;

/** @hime5 msch.shared-actions.setup-action Shared action that prepares the toolchain in a job. */
export const SETUP_ACTION = actionPath("setup");

/** @hime5 msch.shared-actions.verify-action Shared action that runs the repository checks. */
export const VERIFY_ACTION = actionPath("verify");

/** @hime5 msch.shared-actions.maintain-workflow-file File of the reusable workflow that keeps CI caches warm, also used to recognize the host repository. */
export const MAINTAIN_WORKFLOW_FILE = "maintain-caches.yml";

/** @hime5 msch.shared-actions.maintain-workflow Reference of the reusable cache-maintenance workflow. */
export const MAINTAIN_WORKFLOW = workflowPath(MAINTAIN_WORKFLOW_FILE);

/** @hime5 msch.shared-actions.kinds Pattern for the shared-actions or workflows directory of the ecosystems repository. */
const KINDS = String.raw`${REPOSITORY}/(?:shared-actions|workflows)/`;

/** @hime5 msch.shared-actions.actions-use Matches a uses value that calls a shared action or reusable workflow at some ref. */
export const ACTIONS_USE = new RegExp(String.raw`^${KINDS}[^@]+@`, "u");

export const pinned = (path: string): string => `${path}@${ACTIONS_REF}`;

/** @hime5 msch.shared-actions.cache-workflow File of the caller workflow that runs cache maintenance on a schedule. */
export const CACHE_WORKFLOW = "cache.yml";

/** @hime5 msch.shared-actions.finished-workflow File of the reusable workflow that reports when all jobs have finished. */
export const FINISHED_WORKFLOW = "finished.yml";

/** @hime5 msch.shared-actions.default-branch-only Job condition limiting a run to the repository's default branch. */
export const DEFAULT_BRANCH_ONLY =
  "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

/** @hime5 msch.shared-actions.registry-access Expression passing the package registry token secret to a reusable workflow. */
export const REGISTRY_ACCESS = `\${{ secrets.TAKUMI_GUARD_TOKEN }}`;

/** @hime5 msch.shared-actions.cache-workflow-source Generated caller workflow that runs cache maintenance hourly on the default branch. */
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

/** @hime5 msch.shared-actions.pinned-use Matches a shared reference pinned to a full commit, capturing the reference and the commit. */
const PINNED_USE = new RegExp(String.raw`(?<use>${KINDS}[^@\s]+)@(?<ref>[0-9a-f]{40})`, "gu");

export const refsIn = (source: string): readonly string[] =>
  pipe(
    source,
    Str.matchAll(PINNED_USE),
    Arr.fromIterable,
    Arr.flatMap(({ groups }) =>
      pipe(Option.fromNullishOr(groups), Option.flatMap(Rec.get("ref")), Option.toArray),
    ),
  );

export const withoutRefs = (source: string): string =>
  pipe(source, Str.replaceAll(PINNED_USE, "$<use>"));
