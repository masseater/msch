import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { nodeRepositoryFiles } from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Layer, Option, pipe } from "effect";
import { expect } from "vite-plus/test";
import { isMap, parseDocument } from "yaml";

import { SETUP_INPUTS } from "./rewrite-steps.ts";

/** @hime5 msch.test.setup-inputs.action */
const SETUP_ACTION_FILE = ".github/shared-actions/setup/action.yml";

/** @hime5 msch.test.setup-inputs.test-layer */
const testLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

const declaredInputs = (source: string): readonly string[] =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("inputs"), isMap),
    Option.map(({ items }) =>
      pipe(
        items,
        Arr.map(({ key }) => String(key)),
      ),
    ),
    Option.getOrElse((): readonly string[] => []),
  );

layer(testLayer)("the inputs msch writes for the shared setup", (it) => {
  it.effect("name every input of the setup action and no other", () =>
    Effect.gen(function* sameInputs() {
      const files = yield* RepositoryFiles;
      const root = files.resolve(import.meta.dirname, "../../../..");
      const source = yield* files.readFile(files.join(root, SETUP_ACTION_FILE));

      expect(
        pipe(
          SETUP_INPUTS,
          Arr.map(([name]) => name),
        ),
      ).toStrictEqual(
        pipe(
          source,
          Option.map(declaredInputs),
          Option.getOrElse((): readonly string[] => []),
        ),
      );
    }),
  );
});
