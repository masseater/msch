import { Option, pipe } from "effect";
import { isMap, parseDocument } from "yaml";

import { reusableJobText } from "./job-text.ts";
import { DEFAULT_BRANCH_ONLY, MAINTAIN_WORKFLOW, REGISTRY_ACCESS } from "./shared-actions.ts";
import { applyEdits, endOf } from "./yaml-nodes.ts";

/** @hime5 msch.cache-workflow.job-id */
const CALL = "caches";

/**
 * @hime5 msch.cache-workflow.existing
 * @internal
 */
export interface Existing {
  readonly source: string;
  readonly jobs: readonly string[];
}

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
          edits: [
            {
              start: at,
              end: at,
              text: reusableJobText({
                name: CALL,
                needs: jobs,
                condition: `always() && ${DEFAULT_BRANCH_ONLY}`,
                permissions: ["actions: write", "contents: read"],
                uses: MAINTAIN_WORKFLOW,
                secrets: [`TAKUMI_GUARD_TOKEN: ${REGISTRY_ACCESS}`],
              }),
            },
          ],
        }),
    }),
  );
