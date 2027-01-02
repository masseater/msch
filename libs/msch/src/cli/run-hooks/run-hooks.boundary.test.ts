import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { TOOL_NAME } from "@r_masseater/msch-vocabulary";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect, Layer } from "effect";
import { expect } from "vite-plus/test";

import { commitMessage } from "./index.ts";

/** @hime5 msch.test.run-hooks.timeout */
const TIMEOUT = 60_000;

/** @hime5 msch.test.run-hooks.leaves-the-tool-name-out */
const leavesTheToolNameOut = Effect.gen(function* leavesTheToolNameOut() {
  const root = yield* gitRepositoryWith({ "package.json": '{ "type": "module" }\n' });
  const failure = yield* Effect.flip(commitMessage(root, "Not a conventional commit"));

  expect(String(failure)).toContain("message Not a conventional commit");
  expect(String(failure)).not.toContain(`${TOOL_NAME}:`);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("run hooks", (it) => {
  it.effect(
    "leaves the tool name to the line that prints the failure",
    () => leavesTheToolNameOut,
    TIMEOUT,
  );
});
