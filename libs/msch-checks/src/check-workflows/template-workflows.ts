import { RUN_NAME_PREFIX } from "@r_masseater/msch-vocabulary";
import { Array as Arr, Predicate, pipe } from "effect";

import { REGISTRY_ACCESS, pinned, workflowPath } from "./shared-actions.ts";

/**
 * @hime5 msch.template-workflows.template-workflow
 * @internal
 */
export interface TemplateWorkflow {
  readonly name: string;
  readonly source: string;
}

/** @hime5 msch.template-workflows.workflow-template-spec */
interface WorkflowTemplateSpec {
  readonly name: string;
  readonly file: string;
  readonly runName?: string;
  readonly on: readonly string[];
  readonly permissions?: readonly string[];
  readonly inputs?: readonly string[];
  readonly secrets?: readonly string[];
}

const sectionOf = (heading: string, lines: readonly string[] | undefined): readonly string[] => {
  if (Predicate.isUndefined(lines) || Arr.isReadonlyArrayEmpty(lines)) {
    return [];
  }
  return [
    `    ${heading}:`,
    ...pipe(
      lines,
      Arr.map((line) => `      ${line}`),
    ),
  ];
};

const runNameSection = (runName: string | undefined): readonly string[] => {
  if (Predicate.isUndefined(runName)) {
    return [];
  }
  return ["", `run-name: ${runName}`];
};

const workflowTemplateSource = (spec: WorkflowTemplateSpec): string =>
  Arr.join(
    [
      `name: ${spec.name}`,
      ...runNameSection(spec.runName),
      "",
      "on:",
      ...pipe(
        spec.on,
        Arr.map((line) => `  ${line}`),
      ),
      "",
      "permissions: {}",
      "",
      "jobs:",
      `  ${spec.name}:`,
      ...sectionOf("permissions", spec.permissions),
      `    uses: ${pinned(workflowPath(spec.file))}`,
      ...sectionOf("with", spec.inputs),
      ...sectionOf("secrets", spec.secrets),
      "",
    ],
    "\n",
  );

/** @hime5 msch.template-workflows.up-to-date-source */
const UP_TO_DATE_SOURCE = workflowTemplateSource({
  name: "up-to-date",
  file: "up-to-date.yml",
  on: ["pull_request:"],
});

/** @hime5 msch.template-workflows.pr-title-workflow */
const PR_TITLE_WORKFLOW = "pr-title.yml";

/** @hime5 msch.template-workflows.pr-title-source */
const PR_TITLE_SOURCE = workflowTemplateSource({
  name: "pr-title",
  file: PR_TITLE_WORKFLOW,
  on: ["pull_request:", "  types: [opened, synchronize, reopened, edited]"],
});

/** @hime5 msch.template-workflows.verify-renovate-workflow */
const VERIFY_RENOVATE_WORKFLOW = "verify-renovate.yml";

/** @hime5 msch.template-workflows.verify-renovate-source */
const VERIFY_RENOVATE_SOURCE = workflowTemplateSource({
  name: "verify-renovate",
  file: VERIFY_RENOVATE_WORKFLOW,
  on: ["pull_request:", "  types: [opened, synchronize, reopened]"],
  permissions: ["contents: read", "pull-requests: read"],
  secrets: [`TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`],
});

/** @hime5 msch.template-workflows.update-branches-source */
const UPDATE_BRANCHES_SOURCE = workflowTemplateSource({
  name: "update-branches",
  file: "update-branches.yml",
  on: ["workflow_dispatch:"],
  permissions: ["actions: read", "contents: read", "id-token: write"],
});

/** @hime5 msch.template-workflows.publish-source */
const PUBLISH_SOURCE = workflowTemplateSource({
  name: "publish",
  file: "publish.yml",
  runName: `${RUN_NAME_PREFIX}\${{ inputs.workspace }}`,
  on: [
    "workflow_dispatch:",
    "  inputs:",
    "    workspace:",
    "      description: Workspace directory to publish",
    "      required: true",
    "      type: string",
  ],
  permissions: ["actions: write", "contents: write", "id-token: write"],
  inputs: [`workspace: \${{ inputs.workspace }}`],
  secrets: [
    `TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    `TAURI_SIGNING_PRIVATE_KEY: \${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}`,
  ],
});

/** @hime5 msch.template-workflows.release-source */
const RELEASE_SOURCE = workflowTemplateSource({
  name: "release",
  file: "release.yml",
  on: ["workflow_dispatch:"],
  permissions: ["actions: write", "contents: read", "id-token: write"],
  secrets: [`TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`],
});

/**
 * @hime5 msch.template-workflows.pull-request-templates
 * @internal
 */
export const PULL_REQUEST_TEMPLATES: readonly TemplateWorkflow[] = [
  { name: PR_TITLE_WORKFLOW, source: PR_TITLE_SOURCE },
  { name: VERIFY_RENOVATE_WORKFLOW, source: VERIFY_RENOVATE_SOURCE },
];

/**
 * @hime5 msch.workflows.template-sources
 * @internal
 */
export const TEMPLATE_WORKFLOWS: readonly TemplateWorkflow[] = [
  ...PULL_REQUEST_TEMPLATES,
  { name: "up-to-date.yml", source: UP_TO_DATE_SOURCE },
  { name: "update-branches.yml", source: UPDATE_BRANCHES_SOURCE },
  { name: "publish.yml", source: PUBLISH_SOURCE },
  { name: "release.yml", source: RELEASE_SOURCE },
];
