import { Array as Arr, Option, pipe } from "effect";
import { isMap, parseDocument } from "yaml";

import {
  DEFAULT_BRANCH_ONLY,
  MAINTAIN_WORKFLOW,
  REGISTRY_ACCESS,
  pinned,
} from "./shared-actions.ts";
import { applyEdits, endOf } from "./yaml-nodes.ts";

/** @hime5 msch.cache-workflow.indent One YAML indentation level used when writing the cache maintenance job. */
const INDENT = "  ";

/** @hime5 msch.cache-workflow.job-id Job id of the cache maintenance job added to a workflow. */
const CALL = "caches";

/** @internal */
export interface Existing {
  readonly source: string;
  readonly jobs: readonly string[];
}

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

/** @internal */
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
