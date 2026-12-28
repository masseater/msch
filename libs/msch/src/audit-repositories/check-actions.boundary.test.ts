import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkActions } from "./check-actions.ts";

/** @hime5 msch.test.check-actions.workflow */
const WORKFLOW = {
  ".github/workflows/verify.yml":
    "name: verify\non: push\npermissions: {}\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node --version\n",
};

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

  it.effect("are reported as not looked up when fu4 cannot start", () =>
    Effect.gen(function* withoutSettings() {
      const root = yield* gitRepositoryWith({
        ...WORKFLOW,
        "package.json":
          '{ "name": "fixture", "private": true, "devDependencies": { "@r_masseater/msch": "0.0.0" } }\n',
      });
      const problems = yield* checkActions(root);

      expect(
        pipe(
          problems,
          Arr.map(({ rule, message }) => ({ rule, names: Str.includes("vite.config")(message) })),
        ),
      ).toStrictEqual([{ rule: "failed-lookup", names: true }]);
    }),
  );
});
