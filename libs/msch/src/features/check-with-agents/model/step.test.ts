import { layer } from "@effect/vitest";
import type { AgentQuery } from "@r_masseater/node-repo/agent-query";
import { waitForLogs, waitForSpans } from "@r_masseater/workers-otel/vitest-otlp";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp, OtlpSerialization } from "effect/observability";
import { expect } from "vite-plus/test";

import { FixtureFiles, fixtureLayer } from "#/shared/lib/repository.test.support.ts";

import { Rebuttal } from "./answers.ts";
import { runStep } from "./step.ts";

const STAGE = "telemetry-rebut";
const MODEL = "telemetry-model";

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

const exported = Otlp.layerFromConfig({ resource: { serviceName: "msch-step-test" } }).pipe(
  Layer.provide(OtlpSerialization.layerJson),
  Layer.provide(FetchHttpClient.layer),
);

const ownAttributes = { "msch.agents.stage": STAGE, "msch.agents.attempt": 1 };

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
