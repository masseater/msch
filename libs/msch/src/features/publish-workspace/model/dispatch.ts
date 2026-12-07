import { outputOf } from "@r_masseater/masseater-utils/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { Array as Arr, Config, Effect, Schedule, Schema, pipe } from "effect";

import { workspaceDependencies } from "./dependencies.ts";
import type { Step } from "./order.ts";
import { inDependencyOrder } from "./order.ts";

const WORKFLOW = "publish.yml";
const WATCH_INTERVAL = "30 seconds";
const WATCH_RETRIES = 10;
const COMPLETED = "completed";
const SUCCESS = "success";

const Dispatched = Schema.fromJsonString(
  Schema.Struct({ workflow_run_id: Schema.Finite, html_url: Schema.String }),
);

const RunState = Schema.fromJsonString(
  Schema.Struct({ status: Schema.String, conclusion: Schema.NullOr(Schema.String) }),
);

/** @internal */
export interface Due {
  readonly directory: string;
  readonly manifest: VersionedPackageJson;
  readonly npm: boolean;
}

/** @internal */
export const stepsOf = (due: readonly Due[]): readonly Step[] =>
  pipe(
    due,
    Arr.map(({ directory, manifest }): Step => {
      const wanted = workspaceDependencies(manifest);
      return {
        directory,
        needs: pipe(
          due,
          Arr.filter((other) => other.npm && Arr.contains(wanted, other.manifest.name)),
          Arr.map((other) => other.directory),
        ),
      };
    }),
  );

const taggedError = Schema.TaggedError;

/** @internal */
export class PublishFailed extends taggedError<PublishFailed, { readonly brand: unique symbol }>()(
  "PublishFailed",
  { message: Schema.String },
) {}

const dispatch = Effect.fn("publish.dispatch")(function* dispatch(
  repository: string,
  ref: string,
  directory: string,
) {
  const output = yield* outputOf({
    command: "gh",
    args: [
      "api",
      "--method",
      "POST",
      `repos/${repository}/actions/workflows/${WORKFLOW}/dispatches`,
      "-f",
      `ref=${ref}`,
      "-f",
      `inputs[workspace]=${directory}`,
      "-F",
      "return_run_details=true",
    ],
  });
  const run = yield* Schema.decodeEffect(Dispatched)(output);
  yield* Effect.logInfo(`publishing ${directory}: ${run.html_url}`);
  return run.workflow_run_id;
});

const watch = Effect.fn("publish.watch")(function* watch(repository: string, id: number) {
  const finished = yield* outputOf({
    command: "gh",
    args: ["api", `repos/${repository}/actions/runs/${String(id)}`, "--jq", "{status, conclusion}"],
  }).pipe(
    Effect.flatMap(Schema.decodeEffect(RunState)),
    Effect.retry({ schedule: Schedule.spaced(WATCH_INTERVAL), times: WATCH_RETRIES }),
    Effect.repeat({
      schedule: Schedule.spaced(WATCH_INTERVAL),
      until: ({ status }) => status === COMPLETED,
    }),
  );
  return finished.conclusion === SUCCESS;
});

/** @internal */
export const publishInOrder = Effect.fn("publish.publishInOrder")(function* publishInOrder(
  ref: string,
  due: readonly Due[],
) {
  const repository = yield* Config.String("GITHUB_REPOSITORY");
  const finished = yield* inDependencyOrder(stepsOf(due), (directory) =>
    dispatch(repository, ref, directory).pipe(Effect.flatMap((id) => watch(repository, id))),
  );
  const unfinished = pipe(
    finished,
    Arr.filter(({ outcome }) => outcome !== "succeeded"),
  );
  if (Arr.isReadonlyArrayEmpty(unfinished)) {
    return yield* Effect.void;
  }
  const names = pipe(
    unfinished,
    Arr.map(({ directory, outcome }) => `${directory} (${outcome})`),
    Arr.join(", "),
  );
  return yield* PublishFailed.make({ message: `not published: ${names}` });
});
