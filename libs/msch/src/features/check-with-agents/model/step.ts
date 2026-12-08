import type { AgentQuery, AgentRequest } from "@r_masseater/node-repo/agent-query";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

/**
 * How many times an agent step is tried before it is reported as failed.
 * @hime5 msch.step.max-attempts
 */
const ATTEMPTS = 3;

/**
 * Offset from the number of earlier failures to the current attempt number.
 * @hime5 msch.step.next-attempt-offset
 */
const NEXT = 1;

/** Alias for the Effect tagged error constructor used to declare step failures. */
const taggedError = Schema.TaggedError;

/** @internal */
export class StepFailed extends taggedError<StepFailed, { readonly brand: unique symbol }>()(
  "StepFailed",
  { message: Schema.String },
) {}

/**
 * What every agent step needs: the agent query function and the directory where step results are
 * saved.
 * @internal
 */
export interface StepSetup {
  readonly query: AgentQuery;
  readonly stateDirectory: string;
}

/**
 * Agent request of a step without its schema, which is derived from the answer codec.
 * @internal
 */
export type StepRequest = Omit<AgentRequest, "schema">;

/**
 * One agent question with the shape of its answer and a check that rejects bad answers.
 * @internal
 */
export interface Step<Answer> {
  readonly stage: string;
  readonly request: StepRequest;
  readonly answer: Schema.Codec<Answer, unknown>;
  readonly verify: (answer: Answer) => Effect.Effect<Answer, string, RepositoryFiles>;
}

/** Prompt suffix telling the agent why its previous answer was rejected. */
const retryNote = (failures: readonly string[]): string =>
  pipe(
    Arr.last(failures),
    Option.match({
      onNone: () => "",
      onSome: (reason) =>
        `\n\nYour previous answer was rejected: ${reason} Answer again and fix that.`,
    }),
  );

/** Runs an agent step once, decoding and verifying its answer, logging and tracing the attempt. */
const attempt = <Answer>(
  setup: StepSetup,
  { step, failures }: { readonly step: Step<Answer>; readonly failures: readonly string[] },
): Effect.Effect<Answer, string, RepositoryFiles> =>
  Effect.gen(function* attempting() {
    const attributes = {
      "msch.agents.stage": step.stage,
      "msch.agents.attempt": failures.length + NEXT,
      "msch.agents.model": step.request.model,
    };
    yield* Effect.logInfo("agent step started").pipe(Effect.annotateLogs(attributes));
    const output = yield* setup
      .query({
        ...step.request,
        prompt: `${step.request.prompt}${retryNote(failures)}`,
        schema: Schema.toJsonSchemaDocument(step.answer).schema,
      })
      .pipe(Effect.withSpan("agentQuery", { attributes }));
    const answer = yield* Schema.decodeUnknownEffect(step.answer)(output).pipe(
      Effect.mapError((issue) => `the answer does not match the schema: ${issue.message}`),
    );
    return yield* step.verify(answer);
  });

/** Outcome of retrying a step: an answer when one passed, and every rejection reason. */
interface Attempted<Answer> {
  readonly answer: Option.Option<Answer>;
  readonly failures: readonly string[];
}

/** Retries a step until an answer passes or the attempt limit is reached. */
const attempts = <Answer>(
  setup: StepSetup,
  step: Step<Answer>,
): Effect.Effect<Attempted<Answer>, never, RepositoryFiles> => {
  const loop = (
    failures: readonly string[],
  ): Effect.Effect<Attempted<Answer>, never, RepositoryFiles> =>
    Effect.matchEffect(attempt(setup, { step, failures }), {
      onSuccess: (answer) =>
        Effect.succeed<Attempted<Answer>>({ answer: Option.some(answer), failures }),
      onFailure: (error) => {
        const failed = [...failures, error];
        if (failed.length >= ATTEMPTS) {
          return Effect.succeed<Attempted<Answer>>({ answer: Option.none(), failures: failed });
        }
        return loop(failed);
      },
    });
  return loop(Arr.empty());
};

/** Saved result of a step, kept so a rerun with the same prompt reuses it. */
interface StepRecord<Answer> {
  readonly prompt: string;
  readonly failures: readonly string[];
  readonly answer?: Answer | undefined;
}

/** JSON codec of a saved step result for the step's answer shape. */
const recordOf = <Answer>(
  answer: Schema.Codec<Answer, unknown>,
): Schema.Codec<StepRecord<Answer>, string> =>
  Schema.fromJsonString(
    Schema.Struct({
      prompt: Schema.String,
      failures: Schema.Array(Schema.String),
      answer: Schema.optional(answer),
    }),
  );

/** Names the saved-result file of a step from its stage and a hash of its prompt. */
const stateFileOf = <Answer>(
  setup: StepSetup,
  step: Step<Answer>,
): Effect.Effect<{ readonly key: string; readonly file: string }, never, RepositoryFiles> =>
  Effect.gen(function* stateFile() {
    const files = yield* RepositoryFiles;
    const hash = yield* files.hash(step.request.prompt);
    const key = `${step.stage}-${hash}`;
    yield* Effect.annotateCurrentSpan({ "msch.agents.step": key });
    return { key, file: files.join(setup.stateDirectory, `${key}.json`) };
  });

/** Reads a successful answer saved by an earlier run, if any. */
const savedAnswer = <Answer>(
  file: string,
  record: Schema.Codec<StepRecord<Answer>, string>,
): Effect.Effect<Option.Option<Answer>, never, RepositoryFiles> =>
  RepositoryFiles.pipe(
    Effect.flatMap((files) => files.readFile(file)),
    Effect.map((text) =>
      pipe(
        text,
        Option.flatMap(Schema.decodeUnknownOption(record)),
        Option.flatMap(({ answer }) => Option.fromUndefinedOr(answer)),
      ),
    ),
  );

/** Error reporting a step that exhausted its attempts, listing every rejection. */
const failedStep = (key: string, failures: readonly string[]): StepFailed =>
  StepFailed.make({
    message: `step ${key} failed ${String(ATTEMPTS)} times: ${Arr.join(failures, " / ")}`,
  });

/**
 * Runs an agent step with retries, reusing and saving results on disk so reruns do not query again.
 * @internal
 */
export const runStep = Effect.fn("runStep")(function* running<Answer>(
  setup: StepSetup,
  step: Step<Answer>,
) {
  const files = yield* RepositoryFiles;
  const record = recordOf(step.answer);
  const { key, file } = yield* stateFileOf(setup, step);
  const saved = yield* savedAnswer(file, record);
  if (Option.isSome(saved)) {
    return saved.value;
  }
  const { answer, failures } = yield* attempts(setup, step);
  const encoded = yield* Schema.encodeEffect(record)({
    prompt: step.request.prompt,
    failures,
    answer: Option.getOrUndefined(answer),
  }).pipe(Effect.orDie);
  yield* files.writeFile(file, encoded);
  return yield* Effect.fromOption(answer).pipe(Effect.mapError(() => failedStep(key, failures)));
});
