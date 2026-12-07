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

export const VERIFY_RENOVATE_WORKFLOW = "verify-renovate.yml";

export const VERIFY_RENOVATE_SOURCE = Arr.join(
  [
    "name: verify-renovate",
    "",
    "on:",
    "  pull_request:",
    "    types: [opened, synchronize, reopened]",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  verify-renovate:",
    "    permissions:",
    "      contents: read",
    "      pull-requests: read",
    `    uses: ${pinned(workflowPath(VERIFY_RENOVATE_WORKFLOW))}`,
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

const PUBLISH_SOURCE = Arr.join(
  [
    "name: publish",
    "",
    "on:",
    "  workflow_dispatch:",
    "    inputs:",
    "      workspace:",
    "        description: Workspace directory to publish",
    "        required: true",
    "        type: string",
    "",
    "permissions: {}",
    "",
    "jobs:",
    "  publish:",
    "    permissions:",
    "      actions: read",
    "      contents: write",
    "      id-token: write",
    `    uses: ${pinned(workflowPath("publish.yml"))}`,
    "    with:",
    `      workspace: \${{ inputs.workspace }}`,
    "    secrets:",
    `      TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    `      TAURI_SIGNING_PRIVATE_KEY: \${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}`,
    "",
  ],
  "\n",
);

/** @internal */
export const TEMPLATE_WORKFLOWS: readonly TemplateWorkflow[] = [
  { name: "up-to-date.yml", source: UP_TO_DATE_SOURCE, ownInputs: ["up-to-date"] },
  { name: VERIFY_RENOVATE_WORKFLOW, source: VERIFY_RENOVATE_SOURCE, ownInputs: [] },
  { name: "update-branches.yml", source: UPDATE_BRANCHES_SOURCE, ownInputs: [] },
  { name: "publish.yml", source: PUBLISH_SOURCE, ownInputs: [] },
];
