import { ZIZMOR_ONLINE } from "@r_masseater/msch-vocabulary";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";

import { derivedWorkflows } from "#/repository-config/index.ts";
import { MSCH_VERIFY_COMMANDS } from "#/repository-tasks/index.ts";

/** @hime5 msch.check-actions.rule */
const RULE: Parameters<typeof problemInFile>[0] = "action-advisory";

/** @hime5 msch.check-actions.passed */
const PASSED = 0;

/** @internal */
export const checkActions = Effect.fn(function* checkActions(root: string) {
  const files = yield* RepositoryFiles;
  const { workflows } = yield* derivedWorkflows(root);
  if (!workflows) {
    return [];
  }
  const handle = yield* ChildProcess.make("sh", ["-c", MSCH_VERIFY_COMMANDS.fu4], {
    cwd: root,
    env: { [ZIZMOR_ONLINE]: "true" },
    extendEnv: true,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = yield* handle.exitCode;
  if (code === PASSED) {
    return [];
  }
  return [
    problemInFile(RULE)(
      files.join(root, ".github"),
      "fu4 did not pass with the lookups of GitHub advisories on. Its findings are above: move each reported action to a version that fixes it.",
    ),
  ];
}, Effect.scoped);
