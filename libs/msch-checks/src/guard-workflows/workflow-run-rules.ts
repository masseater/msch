import { workflowConcurrency } from "./workflow-concurrency.ts";
import { workflowQueue } from "./workflow-queue.ts";
import { workflowTelemetryAction } from "./workflow-telemetry-action.ts";

/** @hime5 msch.workflow-run-rules.rules */
export const WORKFLOW_RUN_RULES = {
  "workflow-concurrency": workflowConcurrency,
  "workflow-queue": workflowQueue,
  "workflow-telemetry-action": workflowTelemetryAction,
} as const;
