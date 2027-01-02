import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, ConfigProvider, Effect, Layer, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkActions } from "./check-actions.ts";

/** @hime5 msch.test.check-actions.workflow */
const WORKFLOW = {
  ".github/workflows/verify.yml":
    "name: verify\non: push\npermissions: {}\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node --version\n",
};

/** @hime5 msch.test.check-actions.manifest */
const MANIFEST =
  '{ "name": "fixture", "private": true, "devDependencies": { "@r_masseater/msch": "0.0.0" } }\n';

/** @hime5 msch.test.check-actions.checked-out */
const CHECKED_OUT = {
  "package.json": MANIFEST,
  ".github/workflows/call.yml":
    "name: call\non: push\npermissions: {}\njobs:\n  call:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n",
};

/** @hime5 msch.test.check-actions.no-settings */
const NO_SETTINGS = ConfigProvider.fromUnknown({});

const found = Effect.fn(function* found(files: Readonly<Record<string, string>>) {
  const root = yield* gitRepositoryWith({ ...WORKFLOW, ...files });
  const problems = yield* checkActions(root);
  return pipe(
    problems,
    Arr.map(({ rule }) => rule),
  );
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the advisories of actions", (it) => {
  it.effect("are not asked for a repository without msch", () =>
    Effect.gen(function* withoutMsch() {
      const rules = yield* found({ "package.json": '{ "name": "fixture", "private": true }\n' });

      expect(rules).toStrictEqual([]);
    }),
  );

  it.effect("are reported as unchecked when there is no GitHub token", () =>
    Effect.gen(function* withoutToken() {
      const rules = yield* found(CHECKED_OUT);

      expect(rules).toStrictEqual(["action-advisory", "action-advisory"]);
    }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, NO_SETTINGS)),
  );

  it.effect("are not asked for a workflow that calls no action", () =>
    Effect.gen(function* withoutActions() {
      const rules = yield* found({ "package.json": MANIFEST });

      expect(rules).toStrictEqual([]);
    }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, NO_SETTINGS)),
  );
});
