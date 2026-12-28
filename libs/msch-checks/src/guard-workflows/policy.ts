import { definePlugin } from "@r_masseater/fu4";
import type { fu4 } from "@r_masseater/fu4";
import { Array as Arr, Record as Rec, pipe } from "effect";

import { publishTrigger } from "./publish-trigger.ts";
import { releasePlease, releaseProposal } from "./release-please.ts";
import { workflowCommit } from "./workflow-commit.ts";
import { workflowPackage } from "./workflow-package.ts";
import { workflowPathFilter } from "./workflow-path-filter.ts";
import { workflowPath } from "./workflow-path.ts";
import { workflowQueue } from "./workflow-queue.ts";
import { workflowScript } from "./workflow-script.ts";

type Fu4Config = ReturnType<typeof fu4>["settings"]["Type"];

/** @hime5 msch.policy.plugin-name */
const NAME = "msch";

/** @hime5 msch.policy.workflow-plugin */
const plugin = definePlugin({
  rules: {
    "publish-trigger": publishTrigger,
    "release-please": releasePlease,
    "release-proposal": releaseProposal,
    "workflow-commit": workflowCommit,
    "workflow-package": workflowPackage,
    "workflow-path": workflowPath,
    "workflow-path-filter": workflowPathFilter,
    "workflow-queue": workflowQueue,
    "workflow-script": workflowScript,
  },
});

/** @internal */
export const workflowPolicy = (): Fu4Config => ({
  plugins: Rec.singleton(NAME, plugin),
  rules: pipe(
    Rec.keys(plugin.rules),
    Arr.map((rule): readonly [string, "error"] => [`${NAME}/${rule}`, "error"]),
    Rec.fromEntries,
  ),
});
