import type { Array as Arr } from "effect";
import { Effect, FileSystem, Option, Path, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

import { AGENT_PROMPT_VERSION, AGENT_SCHEMA, AgentAnswer, promptOf } from "./agent-prompt.ts";
import type { AgentInput, JudgedFile } from "./judge-input.ts";
import type { Judge } from "./judge.ts";
import { lineOfQuote, unknownBecause } from "./verdict.ts";
import type { Verdict } from "./verdict.ts";

const AGENT_MODEL = "claude-sonnet-5-5";
const AGENT_EFFORT = "medium";
const AGENT_TOOLS = "Read,Grep,Glob";
const AGENT_TIMEOUT = "10 minutes";
const SUCCESS = 0;
const STDERR_TAIL = 400;

/** @internal */
export interface AgentSetup {
  readonly command: Arr.NonEmptyReadonlyArray<string>;
}

/** @internal */
export const CLAUDE: AgentSetup = { command: ["claude"] };

const ClaudeResult = Schema.Struct({
  is_error: Schema.Boolean,
  structured_output: Schema.optional(AgentAnswer),
});

const decodeResult = Schema.decodeUnknownEffect(Schema.fromJsonString(ClaudeResult));

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const argsOf = (input: AgentInput, schema: string): readonly string[] => [
  "-p",
  promptOf(input),
  "--model",
  AGENT_MODEL,
  "--effort",
  AGENT_EFFORT,
  "--restricted",
  "--tools",
  AGENT_TOOLS,
  "--strict-mcp-config",
  "--disable-slash-commands",
  "--no-session-persistence",
  "--permission-mode",
  "dontAsk",
  "--permission-prompts",
  "none",
  "--output-format",
  "json",
  "--json-schema",
  schema,
];

const sandboxOf = Effect.fn("sandboxOf")(function* sandboxOf(files: readonly JudgedFile[]) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "msch-judge-" });
  yield* Effect.forEach(
    files,
    ({ name, text }) => {
      const file = path.join(directory, name);
      return fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, text)));
    },
    { concurrency: "unbounded", discard: true },
  );
  return directory;
});

const textOf = <Failure, Requirements>(
  stream: Stream.Stream<Uint8Array, Failure, Requirements>,
): Effect.Effect<string, Failure, Requirements> =>
  stream.pipe(Stream.decodeText(), Stream.mkString);

const runClaude = Effect.fn("runClaude")(function* runClaude(
  setup: AgentSetup,
  call: { readonly directory: string; readonly args: readonly string[] },
) {
  const [command, ...prefix] = setup.command;
  const handle = yield* ChildProcess.make(command, [...prefix, ...call.args], {
    cwd: call.directory,
    stdin: "ignore",
  });
  const [stdout, stderr, code] = yield* Effect.all(
    [textOf(handle.stdout), textOf(handle.stderr), handle.exitCode],
    { concurrency: "unbounded" },
  );
  if (Number(code) !== SUCCESS) {
    return yield* Effect.fail(
      `claude exited with ${String(code)}: ${pipe(stderr, Str.trim, Str.takeRight(STDERR_TAIL))}`,
    );
  }
  return stdout;
});

const verdictOf = (target: JudgedFile, answer: typeof AgentAnswer.Type): Verdict => {
  if (answer.verdict === "pass") {
    return { status: "pass" };
  }
  if (answer.verdict === "unknown") {
    return unknownBecause(answer.reason);
  }
  return Option.match(lineOfQuote({ text: target.text, quote: answer.quote }), {
    onNone: () => unknownBecause("the quoted text is not in the target file"),
    onSome: (line): Verdict => ({
      status: "violation",
      line,
      quote: answer.quote,
      reason: answer.reason,
    }),
  });
};

const judgeIn = Effect.fn("agentJudge")(function* judgeIn(setup: AgentSetup, input: AgentInput) {
  const directory = yield* sandboxOf([input.target, ...input.context]);
  const schema = yield* encodeJson(AGENT_SCHEMA);
  const stdout = yield* runClaude(setup, { directory, args: argsOf(input, schema) });
  const result = yield* decodeResult(stdout);
  const answer = Option.fromUndefinedOr(result.structured_output);
  if (result.is_error || Option.isNone(answer)) {
    return unknownBecause("claude returned no structured answer");
  }
  return verdictOf(input.target, answer.value);
});

const reasonOf = (failure: unknown): string => {
  if (typeof failure === "string") {
    return failure;
  }
  if (failure instanceof Error) {
    return failure.message;
  }
  return String(failure);
};

/** @internal */
export const agentJudge = (
  setup: AgentSetup,
): Judge<
  AgentInput,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> => ({
  identity: { model: AGENT_MODEL, promptVersion: AGENT_PROMPT_VERSION },
  judge: (input) =>
    judgeIn(setup, input).pipe(
      Effect.scoped,
      Effect.timeout(AGENT_TIMEOUT),
      Effect.match({
        onSuccess: (verdict) => verdict,
        onFailure: (failure) => unknownBecause(reasonOf(failure)),
      }),
    ),
});
