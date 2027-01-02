import { writeOutputs } from "@r_masseater/node-repo/actions";
import { readPackageJson, readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Schema } from "effect";

import { graphTasks, workspacesOf } from "#/publish-workspace/graph.ts";
import { goesToNpm } from "#/publish-workspace/manifest.ts";

import { compatCasesOf } from "./compat-manifest.ts";

/** @hime5 msch.compat-plan.directories */
const Directories = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/** @internal */
export const isChecked = Effect.fn(function* isChecked(directory: string) {
  const plain = yield* readPackageJson(directory);
  if (!goesToNpm(plain)) {
    return false;
  }
  const manifest = yield* readVersionedPackageJson(directory);
  return !Arr.isReadonlyArrayEmpty(compatCasesOf(manifest));
});

/** @internal */
export const writeCompatPlan = Effect.fn(function* writeCompatPlan() {
  const graph = yield* graphTasks;
  const checked = yield* Effect.filter(workspacesOf(graph), isChecked, { concurrency: 1 });
  const encoded = yield* Schema.encodeEffect(Directories)(checked);
  yield* Effect.logInfo(encoded);
  yield* writeOutputs({ directories: encoded });
});
