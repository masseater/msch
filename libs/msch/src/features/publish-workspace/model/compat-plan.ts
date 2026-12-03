import { writeOutputs } from "@r_masseater/masseater-utils/github-workflow";
import {
  readPackageJson,
  readVersionedPackageJson,
} from "@r_masseater/masseater-utils/kestrion/npm";
import { Array as Arr, Effect, Schema } from "effect";

import { compatCasesOf } from "./compat-manifest.ts";
import { goesToNpm } from "./manifest.ts";
import { graphTasks, workspacesOf } from "./plan.ts";

const Directories = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/** @internal */
export const isChecked = Effect.fn("compat.isChecked")(function* isChecked(directory: string) {
  const plain = yield* readPackageJson(directory);
  if (!goesToNpm(plain)) {
    return false;
  }
  const manifest = yield* readVersionedPackageJson(directory);
  return !Arr.isReadonlyArrayEmpty(compatCasesOf(manifest));
});

/** @internal */
export const writeCompatPlan = Effect.fn("publish.compatPlan")(function* writeCompatPlan() {
  const graph = yield* graphTasks;
  const checked = yield* Effect.filter(workspacesOf(graph), isChecked, { concurrency: 1 });
  const encoded = yield* Schema.encodeEffect(Directories)(checked);
  yield* Effect.logInfo(encoded);
  yield* writeOutputs({ directories: encoded });
});
