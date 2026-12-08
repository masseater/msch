import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { SELF_REPOSITORY } from "#/shared/config/index.ts";

/** @hime5 msch.shared-actions.ref */
export const ACTIONS_REF = "aa2ce3cb6cd98b40a55964761d5648caa7380d13";

/** @hime5 msch.shared-actions.repository */
const REPOSITORY = `${SELF_REPOSITORY}/.github`;

export const actionPath = (name: string): string => `${REPOSITORY}/shared-actions/${name}`;

export const workflowPath = (file: string): string => `${REPOSITORY}/workflows/${file}`;

/** @hime5 msch.shared-actions.setup-action */
export const SETUP_ACTION = actionPath("setup");

/** @hime5 msch.shared-actions.verify-action */
export const VERIFY_ACTION = actionPath("verify");

/** @hime5 msch.shared-actions.maintain-workflow-file */
export const MAINTAIN_WORKFLOW_FILE = "maintain-caches.yml";

/** @hime5 msch.shared-actions.maintain-workflow */
export const MAINTAIN_WORKFLOW = workflowPath(MAINTAIN_WORKFLOW_FILE);

/** @hime5 msch.shared-actions.kinds */
const KINDS = String.raw`${REPOSITORY}/(?:shared-actions|workflows)/`;

/** @hime5 msch.shared-actions.actions-use */
export const ACTIONS_USE = new RegExp(String.raw`^${KINDS}[^@]+@`, "u");

export const pinned = (path: string): string => `${path}@${ACTIONS_REF}`;

/** @hime5 msch.shared-actions.cache-workflow */
export const CACHE_WORKFLOW = "cache.yml";

/** @hime5 msch.shared-actions.finished-workflow */
export const FINISHED_WORKFLOW = "finished.yml";

/** @hime5 msch.shared-actions.default-branch-only */
export const DEFAULT_BRANCH_ONLY =
  "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

/** @hime5 msch.shared-actions.registry-access */
export const REGISTRY_ACCESS = `\${{ secrets.TAKUMI_GUARD_TOKEN }}`;

/** @hime5 msch.shared-actions.cache-workflow-source */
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

/** @hime5 msch.shared-actions.pinned-use */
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
