import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { SELF_NAME, SHELL_INTERPRETER, ZIZMOR_ONLINE } from "@r_masseater/msch-vocabulary";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Console, Effect, Option, Record as Rec, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { derivedWorkflows } from "#/repository-config/index.ts";
import { MSCH_VERIFY_COMMANDS } from "#/repository-tasks/index.ts";

/** @hime5 msch.check-actions.rule */
const RULE: Parameters<typeof problemInFile>[0] = "action-advisory";

/** @hime5 msch.check-actions.not-run */
const NOT_RUN: Parameters<typeof problemInFile>[0] = "failed-lookup";

/** @hime5 msch.check-actions.passed */
const PASSED = 0;

const installsMsch = Effect.fn(function* installsMsch(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, PACKAGE_JSON_FILE));
  return pipe(
    text,
    Option.flatMap(decodePackageJson),
    Option.exists(({ dependencies, devDependencies }) =>
      Rec.has({ ...dependencies, ...devDependencies }, SELF_NAME),
    ),
  );
});

const textOf = <Failure>(
  bytes: Stream.Stream<Uint8Array, Failure>,
): Effect.Effect<string, Failure> =>
  bytes.pipe(Stream.decodeText(), Stream.mkString, Effect.map(Str.trim));

const runOnline = Effect.fn(function* runOnline(root: string) {
  const handle = yield* ChildProcess.make(SHELL_INTERPRETER.sh, ["-c", MSCH_VERIFY_COMMANDS.fu4], {
    cwd: root,
    env: { [ZIZMOR_ONLINE]: "true" },
    extendEnv: true,
    stdin: "ignore",
  });
  return yield* Effect.all(
    {
      findings: textOf(handle.stdout),
      reason: textOf(handle.stderr),
      code: handle.exitCode,
    },
    { concurrency: "unbounded" },
  );
}, Effect.scoped);

const problemFor = (
  directory: string,
  { findings, reason }: { readonly findings: string; readonly reason: string },
): ReturnType<ReturnType<typeof problemInFile>> => {
  if (Str.isEmpty(findings)) {
    return problemInFile(NOT_RUN)(directory, `fu4 could not check the actions: ${reason}`);
  }
  return problemInFile(RULE)(
    directory,
    "fu4 did not pass with the lookups of GitHub advisories on. Its findings are above: move each reported action to a version that fixes it.",
  );
};

/** @internal */
export const checkActions = Effect.fn(function* checkActions(root: string) {
  const files = yield* RepositoryFiles;
  const { workflows } = yield* derivedWorkflows(root);
  const checked = yield* installsMsch(root);
  if (!workflows || !checked) {
    return [];
  }
  const { code, ...output } = yield* runOnline(root);
  if (code === PASSED) {
    return [];
  }
  yield* Console.log(output.findings);
  return [problemFor(files.join(root, ".github"), output)];
});
