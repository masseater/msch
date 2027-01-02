import { h56m } from "@r_masseater/h56m";
import { SHELL_INTERPRETER, TOOL_NAME } from "@r_masseater/msch-vocabulary";
import { baseRevision } from "@r_masseater/msch-workspace/base-revision";
import { checksFailed } from "@r_masseater/vpa";
import { commitlint } from "@r_masseater/vpa-commitlint";
import { prePush } from "@r_masseater/vpa-git-hooks";
import { Array as Arr, Effect, Option } from "effect";
import { ChildProcess } from "effect/process";

/** @hime5 msch.run-hooks.passed */
const PASSED = 0;

/** @hime5 msch.run-hooks.head */
const HEAD = "HEAD";

type Task = ReturnType<typeof h56m>["task"];

const running = Effect.fn(function* running(root: string, task: Task, args: readonly string[]) {
  const handle = yield* ChildProcess.make(
    SHELL_INTERPRETER.sh,
    ["-c", `${task.command} "$@"`, TOOL_NAME, ...args],
    {
      cwd: root,
      extendEnv: true,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  const code = yield* handle.exitCode;
  if (code !== PASSED) {
    return yield* checksFailed(Arr.join(args, " "));
  }
  return yield* Effect.void;
}, Effect.scoped);

/** @internal */
export const staged = (root: string): ReturnType<typeof running> =>
  running(root, h56m().task, ["staged"]);

/** @internal */
export const commitFile = (root: string, file: string): ReturnType<typeof running> =>
  running(root, commitlint().task, ["file", file]);

/** @internal */
export const commitMessage = (root: string, message: string): ReturnType<typeof running> =>
  running(root, commitlint().task, ["message", message]);

/** @internal */
export const pushed = Effect.fn(function* pushed(root: string) {
  yield* prePush(root);
  const base = yield* baseRevision(root).pipe(Effect.orElseSucceed(() => Option.none<string>()));
  const range = Option.match(base, {
    onNone: () => HEAD,
    onSome: (revision) => `${revision}..${HEAD}`,
  });
  yield* running(root, h56m().task, ["commits", range]);
});
