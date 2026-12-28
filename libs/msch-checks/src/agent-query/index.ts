import type { EffortLevel, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { reasonOf } from "@r_masseater/quinvaro";
import { Effect, Option, Schema, Stream, pipe } from "effect";

/** @hime5 msch.agent-query.sdk-package */
const SDK = "@anthropic-ai/claude-agent-sdk";

/** @hime5 msch.agent-query.agent-request */
interface AgentRequest {
  readonly directory: string;
  readonly prompt: string;
  readonly schema: Readonly<Record<string, unknown>>;
  readonly tools: readonly string[];
  readonly allowed: readonly string[];
  readonly model: string;
  readonly effort: EffortLevel;
  readonly maxTurns: number;
}

/** @hime5 msch-checks.agent-query.service-tag */
type AgentQuery = (request: AgentRequest) => Effect.Effect<unknown, string>;

/** @hime5 msch.agent-query.result-message */
const ResultMessage = Schema.Struct({
  type: Schema.Literal("result"),
  subtype: Schema.String,
  is_error: Schema.Boolean,
  structured_output: Schema.optional(Schema.Unknown),
});

type Result = typeof ResultMessage.Type;

const isResult = Schema.is(ResultMessage);

/** @hime5 msch.agent-query.load-sdk */
const loadSdk = Effect.tryPromise({
  try: () => import("@anthropic-ai/claude-agent-sdk"),
  catch: () =>
    `${SDK} is not installed. Add it to the devDependencies of the repository root to run agents.`,
});

const answerOf = (message: Result): Effect.Effect<unknown, string> => {
  if (message.is_error || message.subtype !== "success") {
    return Effect.fail(`the agent ended with ${message.subtype}`);
  }
  return Effect.fromOption(Option.fromUndefinedOr(message.structured_output)).pipe(
    Effect.mapError(() => "the agent returned no structured output"),
  );
};

const lastResult = (
  messages: AsyncIterable<SDKMessage>,
): Effect.Effect<Option.Option<Result>, string> =>
  pipe(Stream.fromAsyncIterable(messages, reasonOf), Stream.filter(isResult), Stream.runLast);

/** @internal */
export const sdkAgentQuery: AgentQuery = Effect.fn(function* querying(request: AgentRequest) {
  const sdk = yield* loadSdk;
  const messages = sdk.query({
    prompt: request.prompt,
    options: {
      cwd: request.directory,
      model: request.model,
      effort: request.effort,
      tools: [...request.tools],
      allowedTools: [...request.allowed],
      permissionMode: "dontAsk",
      settingSources: [],
      mcpServers: {},
      strictMcpConfig: true,
      persistSession: false,
      maxTurns: request.maxTurns,
      outputFormat: { type: "json_schema", schema: { ...request.schema } },
    },
  });
  const result = yield* lastResult(messages);
  const message = yield* Effect.fromOption(result).pipe(
    Effect.mapError(() => "the agent ended without a result"),
  );
  return yield* answerOf(message);
});
