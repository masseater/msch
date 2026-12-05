import { Array as Arr, Option, pipe } from "effect";
import { isMap, parseDocument } from "yaml";

import {
  DEFAULT_BRANCH_ONLY,
  MAINTAIN_WORKFLOW,
  REGISTRY_ACCESS,
  pinned,
} from "./shared-actions.ts";
import { applyEdits, endOf } from "./yaml-nodes.ts";

const INDENT = "  ";
const CALL = "caches";

/** @internal */
export interface Existing {
  readonly source: string;
  readonly jobs: readonly string[];
  readonly telemetryNeeds: readonly number[];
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
export const addMaintainJob = ({ source, jobs, telemetryNeeds }: Existing): string =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("jobs", true), isMap),
    Option.flatMap(endOf),
    Option.match({
      onNone: () => source,
      onSome: (at) =>
        applyEdits({
          source,
          edits: [
            { start: at, end: at, text: jobText(jobs) },
            ...pipe(
              telemetryNeeds,
              Arr.map((start) => ({ start, end: start, text: `, ${CALL}` })),
            ),
          ],
        }),
    }),
  );
