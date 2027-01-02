import { defineRule, inputKind } from "@r_masseater/fu4";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { beforeRefOf, rootOf, stringOf, valuesNamed } from "./yaml.ts";

/** @hime5 msch.workflow-telemetry-action.banned */
const BANNED = "dash0hq/otel-cicd-action";

/** @hime5 msch.workflow-telemetry-action.message */
const MESSAGE =
  "sends the email address of the commit author as it is, and anyone can read the telemetry of a public repository. Export the OpenTelemetry spans of the checks with the shared `telemetry-files` action instead.";

/**
 * @hime5 msch.workflow-telemetry-action.rule
 * @internal
 */
export const workflowTelemetryAction = defineRule({
  meta: {
    description: `Reports ${BANNED}, because it sends the email address of the commit author`,
    kinds: [inputKind().workflow, inputKind().action],
  },
  check: (context): void => {
    const found = pipe(
      rootOf(context),
      Option.toArray,
      Arr.flatMap(valuesNamed("uses")),
      Arr.flatMap((node) => pipe(Option.some(node), stringOf, Option.toArray)),
      Arr.filter(({ text }) => Str.toLowerCase(beforeRefOf(text)) === BANNED),
    );
    for (const { line, column } of found) {
      context.report({ line, column, message: MESSAGE });
    }
  },
});
