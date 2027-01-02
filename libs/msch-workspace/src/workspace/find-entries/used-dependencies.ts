import { parent } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Order, pipe } from "effect";

import { owningWorkspace } from "#/workspace/cargo-crates.ts";
import { workspaceDirectories } from "#/workspace/workspace-projects.ts";

import { workspaceAt } from "./declared-dependencies.ts";
import type { DeclaringWorkspace, UsedDependencies } from "./declared-dependencies.ts";
import { launchedIn } from "./launched-dependencies.ts";
import { namedDependencies } from "./named-dependencies.ts";

/** @hime5 msch.used-dependencies.root */
const ROOT = "";

/** @hime5 msch.used-dependencies.current */
const CURRENT = ".";

/** @hime5 msch.used-dependencies.read-concurrency */
const READ_CONCURRENCY = 16;

const sortedOnce = (names: readonly string[]): readonly string[] =>
  Arr.sort(Arr.dedupe(names), Order.String);

const mergedUses = (found: readonly UsedDependencies[]): readonly UsedDependencies[] =>
  pipe(
    found,
    Arr.map(({ directory }) => directory),
    sortedOnce,
    Arr.map((directory) => ({
      directory,
      names: sortedOnce(
        pipe(
          found,
          Arr.filter((used) => used.directory === directory),
          Arr.flatMap(({ names }) => names),
        ),
      ),
    })),
    Arr.filter(({ names }) => Arr.isReadonlyArrayNonEmpty(names)),
  );

/** @internal */
export const usedDependencies = Effect.fn(function* usedDependencies(root: string) {
  const found = yield* workspaceDirectories(root);
  const directories = pipe(
    found,
    Arr.filter((directory) => directory !== CURRENT),
  );
  const top = yield* workspaceAt(root, ROOT);
  const workspaces: readonly DeclaringWorkspace[] = yield* Effect.forEach(
    directories,
    (directory) => workspaceAt(root, directory),
    { concurrency: READ_CONCURRENCY },
  );
  const launched = yield* Effect.forEach(
    [top, ...workspaces],
    (workspace) => launchedIn(root, workspace, top),
    { concurrency: READ_CONCURRENCY },
  );
  const ownerOf = (file: string): DeclaringWorkspace =>
    pipe(
      owningWorkspace(directories)(parent(file)),
      Option.flatMap((owner) =>
        pipe(
          workspaces,
          Arr.findFirst(({ directory }) => directory === owner),
        ),
      ),
      Option.getOrElse(() => top),
    );
  const named = yield* namedDependencies({ root, ownerOf }, directories);
  return mergedUses([...Arr.flatten(launched), ...named]);
});
