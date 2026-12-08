import { layer } from "@effect/vitest";
import type { AgentQuery } from "@r_masseater/node-repo/agent-query";
import { FixtureFiles, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { waitForLogs, waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp, OtlpSerialization } from "effect/observability";
import { expect } from "vite-plus/test";

import { Rebuttal } from "./answers.ts";
import { runStep } from "./step.ts";

/** @hime5 msch.test.step.stage Stage name the test step runs under, looked for in the exported logs and spans. */
const STAGE = "telemetry-rebut";

/** @hime5 msch.test.step.model Model name the test step requests, expected on the agent query span. */
const MODEL = "telemetry-model";

/** @hime5 msch.test.step.step Agent step that asks one turn for a rebuttal and accepts any answer. */
const STEP = {
  stage: STAGE,
  request: {
    directory: ".",
    prompt: "You rebut.",
    model: MODEL,
    effort: "high",
    tools: [],
    allowed: [],
    maxTurns: 1,
  },
  answer: Rebuttal,
  verify: Effect.succeed,
} as const;

const answered: AgentQuery = () => Effect.succeed({ upheld: true, reason: "Checked." });

/** @hime5 msch.test.step.exporter OTLP exporter layer that sends the step's telemetry as JSON to the test collector. */
const exported = Otlp.layerFromConfig({ resource: { serviceName: "msch-step-test" } }).pipe(
  Layer.provide(OtlpSerialization.layerJson),
  Layer.provide(FetchHttpClient.layer),
);

/** @hime5 msch.test.step.own-attributes Attributes every log and span of the step must carry to name its stage and attempt. */
const ownAttributes = { "msch.agents.stage": STAGE, "msch.agents.attempt": 1 };

/** @hime5 msch.test.step.names-the-step-in-flight Checks that a running step logs its start and traces its agent query with stage, attempt and model, so a stuck step can be identified. */
const namesTheStepInFlight = Effect.gen(function* namesTheStepInFlight() {
  const fixtures = yield* FixtureFiles;
  const stateDirectory = yield* fixtures.makeTempDirectory;
  const step = runStep({ query: answered, stateDirectory }, STEP);
  yield* exported.pipe(
    Layer.build,
    Effect.flatMap((context) => Effect.provideContext(step, context)),
    Effect.scoped,
  );
  const [started] = yield* waitForLogs({
    where: ({ attributes }) => attributes["msch.agents.stage"] === STAGE,
  });
  const [query] = yield* waitForSpans({
    where: ({ name, attributes }) =>
      name === "agentQuery" && attributes["msch.agents.stage"] === STAGE,
  });

  expect({ log: started, span: query }).toMatchObject({
    log: { body: "agent step started", attributes: ownAttributes },
    span: { attributes: { ...ownAttributes, "msch.agents.model": MODEL } },
  });
});

layer(fixtureLayer)("runStep telemetry", (it) => {
  it.effect("logs and traces each attempt with its stage, so a stuck step is named", () =>
    Effect.scoped(namesTheStepInFlight),
  );
});
