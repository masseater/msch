import { Array as Arr } from "effect";

import { REGISTRY_ACCESS, pinned, workflowPath } from "./shared-actions.ts";

/**
 * Workflow that msch writes into each repository, with the inputs that repository may set itself.
 * @internal
 */
export interface TemplateWorkflow {
  readonly name: string;
  readonly source: string;
  readonly ownInputs: readonly string[];
}

/**
 * Caller workflow that runs the shared up-to-date check on pull requests.
 * @hime5 msch.template-workflows.up-to-date-source
 */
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

/**
 * File name of the workflow that verifies Renovate pull requests.
 * @hime5 msch.template-workflows.verify-renovate-workflow
 */
export const VERIFY_RENOVATE_WORKFLOW = "verify-renovate.yml";

/**
 * Caller workflow that runs the shared Renovate verification on pull requests.
 * @hime5 msch.template-workflows.verify-renovate-source
 */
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

/**
 * Caller workflow that updates open branches after each push to main.
 * @hime5 msch.template-workflows.update-branches-source
 */
const UPDATE_BRANCHES_SOURCE = Arr.join(
  [
    "name: update-branches",
    "",
    "on:",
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

/**
 * Caller workflow that publishes one workspace on manual dispatch through the shared publish
 * workflow.
 * @hime5 msch.template-workflows.publish-source
 */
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

/**
 * Every caller workflow msch keeps in sync in a repository.
 * @internal
 * @hime5 msch.template-workflows.template-workflows
 */
export const TEMPLATE_WORKFLOWS: readonly TemplateWorkflow[] = [
  { name: "up-to-date.yml", source: UP_TO_DATE_SOURCE, ownInputs: ["up-to-date"] },
  { name: VERIFY_RENOVATE_WORKFLOW, source: VERIFY_RENOVATE_SOURCE, ownInputs: [] },
  { name: "update-branches.yml", source: UPDATE_BRANCHES_SOURCE, ownInputs: [] },
  { name: "publish.yml", source: PUBLISH_SOURCE, ownInputs: [] },
];
