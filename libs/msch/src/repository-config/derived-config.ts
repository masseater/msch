import { collectWorkspaceSettings } from "@r_masseater/msch-checks/build-workspace-settings";
import { ownPeers } from "@r_masseater/msch-checks/check-dependencies";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { composedConfig } from "./composed-config/index.ts";
import { derivedCargo } from "./derived-cargo.ts";
import { runOf } from "./repository-run.ts";
import { withRemoteCache } from "./shared-cache.ts";
import { collectTaskFacts } from "./task-facts.ts";

/** @hime5 msch.derived-config.keys */
type Keys = Option.Option<readonly string[]>;

/** @hime5 msch.derived-config.workspace-keys */
const WORKSPACE_KEYS = ["bannedFiles", "fallow", "lint", "run", "test", "treelint", "wism", "y8"];

/** @hime5 msch.derived-config.peer-keys */
const PEER_KEYS = ["treelint"];

/** @hime5 msch.derived-config.cargo-keys */
const CARGO_KEYS = ["dependencies", "run"];

const isAsked =
  (keys: Keys) =>
  (names: readonly string[]): boolean =>
    Option.match(keys, {
      onNone: () => true,
      onSome: (asked) => Arr.isReadonlyArrayNonEmpty(Arr.intersection(asked, names)),
    });

const withTasksForHooks = (keys: Keys, given: UserConfig): Keys =>
  pipe(
    keys,
    Option.map((asked) => {
      if (Arr.contains(asked, "gitHooks") && "gitHooks" in given) {
        return Arr.append(asked, "run");
      }
      return asked;
    }),
  );

const collected = <Value, Failure, Services>(
  isNeeded: boolean,
  collecting: Effect.Effect<Value, Failure, Services>,
): Effect.Effect<Option.Option<Value>, Failure, Services> => {
  if (isNeeded) {
    return Effect.asSome(collecting);
  }
  return Effect.succeedNone;
};

/** @internal */
export const derivedConfig = Effect.fn(function* derivedConfig(
  root: string,
  given: UserConfig,
  asked: Keys = Option.none(),
) {
  const keys = withTasksForHooks(asked, given);
  const needs = isAsked(keys);
  const [workspace, peers, cargo, prepared, tasks] = yield* Effect.all(
    [
      collected(needs(WORKSPACE_KEYS), collectWorkspaceSettings({ root })),
      collected(needs(PEER_KEYS), ownPeers(root)),
      collected(needs(CARGO_KEYS), derivedCargo(root)),
      withRemoteCache(root, given),
      collected(needs(["run"]), collectTaskFacts(root)),
    ],
    { concurrency: "unbounded" },
  );
  const taskFacts = Option.all({ workspace, cargo, tasks });
  const run = yield* Option.match(taskFacts, {
    onNone: () => Effect.succeedNone,
    onSome: ({ tasks: found, ...facts }) =>
      Effect.asSome(runOf({ given: prepared, ...facts, ...found })),
  });
  return yield* composedConfig({
    given: prepared,
    keys,
    workspace,
    peers,
    usesCargo: pipe(cargo, Option.flatten, Option.isSome),
    run,
  });
});
