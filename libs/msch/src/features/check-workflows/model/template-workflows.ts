import { Array as Arr } from "effect";

import { REGISTRY_ACCESS, pinned, workflowPath } from "./shared-actions.ts";

/** @internal */
export interface TemplateWorkflow {
  readonly name: string;
  readonly source: string;
  readonly ownInputs: readonly string[];
}

const UP_TO_DATE_SOURCE = Arr.join(
  [
    "name: up-to-date",
    "",
    "on:",
    "  pull_request:",
    "    types: [opened, synchronize, reopened, ready_for_review, edited]",
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  up-to-date:",
    "    permissions:",
    "      actions: write",
    "      contents: read",
    "      pull-requests: read",
    `    uses: ${pinned(workflowPath("up-to-date.yml"))}`,
    "    with:",
    "      full-check: false",
    "    secrets:",
    `      TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    "",
  ],
  "\n",
);

const UPDATE_BRANCHES_SOURCE = Arr.join(
  [
    "name: update-branches",
    "",
    "on:",
    "  push:",
    "    branches: [main]",
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  update-branches:",
    "    permissions:",
    "      actions: read",
    "      contents: read",
    "      id-token: write",
    `    uses: ${pinned(workflowPath("update-branches.yml"))}`,
    "",
  ],
  "\n",
);

/** @internal */
export const TEMPLATE_WORKFLOWS: readonly TemplateWorkflow[] = [
  { name: "up-to-date.yml", source: UP_TO_DATE_SOURCE, ownInputs: ["up-to-date"] },
  { name: "update-branches.yml", source: UPDATE_BRANCHES_SOURCE, ownInputs: [] },
];
