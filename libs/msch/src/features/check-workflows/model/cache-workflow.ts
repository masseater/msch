import { Array as Arr, Option, pipe } from "effect";
import { isMap, parseDocument } from "yaml";

import {
  DEFAULT_BRANCH_ONLY,
  MAINTAIN_WORKFLOW,
  REGISTRY_ACCESS,
  pinned,
} from "./shared-actions.ts";
import { applyEdits, endOf } from "./yaml-nodes.ts";

/**
 * One YAML indentation level used when writing the cache maintenance job.
 * @hime5 msch.cache-workflow.indent
 */
const INDENT = "  ";

/**
 * Job id of the cache maintenance job added to a workflow.
 * @hime5 msch.cache-workflow.job-id
 */
const CALL = "caches";

/**
 * A workflow's source text together with the jobs the cache maintenance job must wait for.
 * @internal
 */
export interface Existing {
  readonly source: string;
  readonly jobs: readonly string[];
}

/**
 * Renders the YAML of the job that calls the shared cache maintenance workflow after the given
 * jobs, on the default branch only.
 */
const jobText = (jobs: readonly string[]): string =>
  pipe(
    [
      "",
      `${INDENT}${CALL}:`,
      `${INDENT}${INDENT}needs: [${pipe(jobs, Arr.join(", "))}]`,
      `${INDENT}${INDENT}if: always() && ${DEFAULT_BRANCH_ONLY}`,
      `${INDENT}${INDENT}permissions:`,
      `${INDENT}${INDENT}${INDENT}actions: write`,
      `${INDENT}${INDENT}${INDENT}contents: read`,
      `${INDENT}${INDENT}uses: ${pinned(MAINTAIN_WORKFLOW)}`,
      `${INDENT}${INDENT}secrets:`,
      `${INDENT}${INDENT}${INDENT}TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`,
    ],
    Arr.map((line) => `${line}\n`),
    Arr.join(""),
  );

/**
 * Appends the cache maintenance job to a workflow's jobs, leaving the source unchanged when it has
 * no jobs map.
 * @internal
 */
export const addMaintainJob = ({ source, jobs }: Existing): string =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("jobs", true), isMap),
    Option.flatMap(endOf),
    Option.match({
      onNone: () => source,
      onSome: (at) =>
        applyEdits({
          source,
          edits: [{ start: at, end: at, text: jobText(jobs) }],
        }),
    }),
  );
