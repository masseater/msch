import { Array as Arr, Effect, Stdio, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

/** @hime5 msch.clippy-run.success */
const SUCCESS = 0;

/** @hime5 msch.clippy-run.arguments */
const CLIPPY: readonly string[] = ["clippy", "--workspace", "--all-targets", "--locked"];

/** @hime5 msch.clippy-run.environment */
const ENVIRONMENT = {
  CARGO_BUILD_WARNINGS: "deny",
  CARGO_FUTURE_INCOMPAT_REPORT_FREQUENCY: "never",
  CARGO_TERM_COLOR: "never",
};

/** @hime5 msch.clippy-run.warning-start */
const WARNING_START = "warning:";

/** @hime5 msch.clippy-run.ran */
interface Ran {
  readonly passed: boolean;
  readonly warnings: readonly string[];
}

const ran = Effect.fn(function* ran(root: string, added: readonly string[]) {
  const stdio = yield* Stdio.Stdio;
  const handle = yield* ChildProcess.make("cargo", [...CLIPPY, ...added], {
    cwd: root,
    env: ENVIRONMENT,
    extendEnv: true,
    stdin: "ignore",
    stdout: "inherit",
  });
  const printed = yield* handle.stderr.pipe(
    Stream.decodeText(),
    Stream.tap((text) => Stream.make(text).pipe(Stream.run(stdio.stderr({ endOnDone: false })))),
    Stream.mkString,
  );
  const code = yield* handle.exitCode;
  const result: Ran = {
    passed: Number(code) === SUCCESS,
    warnings: pipe(Str.split(printed, "\n"), Arr.filter(Str.startsWith(WARNING_START))),
  };
  return result;
}, Effect.scoped);

/** @internal */
export const clippyRun = Effect.fn(function* clippyRun(root: string) {
  const first = yield* ran(root, []);
  if (!first.passed || Arr.isReadonlyArrayEmpty(first.warnings)) {
    return first;
  }
  return yield* ran(root, ["--offline"]);
});
