import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Cause, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkOverrides } from "./overrides.ts";

/** @hime5 msch.test.overrides.packages */
const PACKAGES = {
  "package.json":
    '{ "private": true, "dependencies": { "dependent": "file:vendor/dependent", "peer": "file:vendor/peer" } }\n',
  "vendor/dependent/package.json":
    '{ "name": "dependent", "version": "1.0.0", "peerDependencies": { "peer": "^1.0.0" } }\n',
  "vendor/peer/package.json": '{ "name": "peer", "version": "2.0.0" }\n',
} as const;

/** @hime5 msch.test.overrides.unresolvable */
const UNRESOLVABLE = {
  "package.json": '{ "private": true, "dependencies": { "absent": "file:vendor/absent" } }\n',
  "pnpm-workspace.yaml": 'packages:\n  - libs/*\noverrides:\n  "absent>peer": "-"\n',
} as const;

const rulesFor = Effect.fn(function* rulesFor(override: string) {
  const root = yield* gitRepositoryWith({
    ...PACKAGES,
    "pnpm-workspace.yaml": `packages:\n  - libs/*\noverrides:\n  "${override}": "-"\n`,
  });
  const problems = yield* checkOverrides(root);
  return pipe(
    problems,
    Arr.map((problem) => problem.rule),
  );
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("checkOverrides", (it) => {
  it.effect("keeps an override that hides an unmet peer", () =>
    Effect.gen(function* keepsNeeded() {
      const rules = yield* rulesFor("dependent>peer");

      expect(rules).toStrictEqual([]);
    }),
  );

  it.effect("flags an override that changes nothing", () =>
    Effect.gen(function* flagsUnused() {
      const rules = yield* rulesFor("dependent>absent");

      expect(rules).toStrictEqual(["unused-override"]);
    }),
  );

  it.effect("fails with what pnpm printed when the workspace cannot be resolved", () =>
    Effect.gen(function* reportsPnpm() {
      const root = yield* gitRepositoryWith(UNRESOLVABLE);
      const failure = yield* Effect.flip(checkOverrides(root));

      expect(Cause.pretty(Cause.fail(failure))).toContain("vendor/absent");
    }),
  );
});
