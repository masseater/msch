import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { SELF_REPOSITORY } from "#/shared/config/index.ts";

export const ACTIONS_REF = "6cb877c41ddc34de01dd1447430da4e282e12a09";

const REPOSITORY = `${SELF_REPOSITORY}/.github`;

export const actionPath = (name: string): string => `${REPOSITORY}/shared-actions/${name}`;

export const workflowPath = (file: string): string => `${REPOSITORY}/workflows/${file}`;

export const SETUP_ACTION = actionPath("setup");

export const VERIFY_ACTION = actionPath("verify");

export const MAINTAIN_WORKFLOW_FILE = "maintain-caches.yml";

export const MAINTAIN_WORKFLOW = workflowPath(MAINTAIN_WORKFLOW_FILE);

const KINDS = String.raw`${REPOSITORY}/(?:shared-actions|workflows)/`;

export const ACTIONS_USE = new RegExp(String.raw`^${KINDS}[^@]+@`, "u");

export const pinned = (path: string): string => `${path}@${ACTIONS_REF}`;

export const CACHE_WORKFLOW = "cache.yml";

export const FINISHED_WORKFLOW = "finished.yml";

export const DEFAULT_BRANCH_ONLY =
  "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";

export const REGISTRY_ACCESS = `\${{ secrets.TAKUMI_GUARD_TOKEN }}`;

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
