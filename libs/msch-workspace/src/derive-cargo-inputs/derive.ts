import { relativeTo } from "@r_masseater/quinvaro";
import {
  nodeRepositoryFiles,
  nodeServicesLayer,
} from "@r_masseater/repo-kit/node-repository-files";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Console, Effect, Equal, Layer, Option, String as Str, pipe } from "effect";

import { collectPlacedIgnoredDirectories } from "#/ignored-directories/index.ts";
import { startedOnce } from "#/started-once/index.ts";

import { PNPM_WORKSPACE_FILE, sourceIn } from "./cached-source.ts";
import {
  EVERY_READ,
  cargoInputsOf,
  crateNamesOf,
  everyReadOutside,
  scopedExtra,
} from "./cargo-inputs.ts";
import type { CargoInput, DerivedInputs } from "./cargo-inputs.ts";
import { LOCK_FILE } from "./cargo-metadata.ts";
import type { CargoWorkspace } from "./cargo-metadata.ts";
import { quietWhileUnwritten } from "./read-metadata.ts";

/** @hime5 msch.derive.node-layer */
const nodeLayer = Layer.provideMerge(nodeRepositoryFiles, nodeServicesLayer);

/** @hime5 msch.cargo-inputs.options */
export interface CargoInputOptions {
  readonly directory: string;
  readonly extras?: readonly string[];
}

const workspaceIn = Effect.fn(function* workspaceIn(root: string) {
  const workspace: CargoWorkspace = {
    ...(yield* sourceIn(root)),
    ignored: yield* collectPlacedIgnoredDirectories(root),
  };
  return workspace;
});

const warn = (root: string, reason: string): Effect.Effect<void> =>
  Console.error(
    `msch: the cargo workspace in ${root} could not be read, so its cargo tasks track every file they read: ${reason}`,
  );

const loaded = (
  root: string,
): Effect.Effect<Option.Option<CargoWorkspace>, never, Layer.Success<typeof nodeLayer>> =>
  workspaceIn(root).pipe(
    Effect.asSome,
    Effect.catchTag("MetadataFailed", quietWhileUnwritten),
    Effect.tapError((cause) => warn(root, String(cause))),
    Effect.orElseSucceed(() => Option.none<CargoWorkspace>()),
  );

const loadedOnce = startedOnce<Option.Option<CargoWorkspace>>();

const loadWorkspace = (root: string): Promise<Option.Option<CargoWorkspace>> =>
  loadedOnce(root, () => Effect.runPromise(loaded(root).pipe(Effect.provide(nodeLayer))));

const nearestHolding = (
  name: string,
  directory: string,
): Effect.Effect<Option.Option<string>, never, RepositoryFiles> =>
  Effect.gen(function* findNearestHolding() {
    const files = yield* RepositoryFiles;
    if (yield* files.exists(files.join(directory, name))) {
      return Option.some(directory);
    }
    const parent = files.dirname(directory);
    if (parent === directory) {
      return Option.none<string>();
    }
    return yield* nearestHolding(name, parent);
  });

/** @hime5 msch.derive.roots */
interface Roots {
  readonly cargo: Option.Option<string>;
  readonly packages: Option.Option<string>;
}

const rootsAbove = Effect.fn(function* rootsAbove(directory: string) {
  return {
    cargo: yield* nearestHolding(LOCK_FILE, directory),
    packages: yield* nearestHolding(PNPM_WORKSPACE_FILE, directory),
  } satisfies Roots;
});

const sharedRoot = ({ cargo, packages }: Roots): Option.Option<string> =>
  cargo.pipe(
    Option.filter((root) =>
      pipe(
        packages,
        Option.getOrElse(() => root),
        Equal.equals(root),
      ),
    ),
  );

const nestedIn = ({ cargo, packages }: Roots): string =>
  pipe(
    Option.all([packages, cargo]),
    Option.flatMap(([above, below]) => relativeTo(above)(below)),
    Option.getOrElse(() => ""),
  );

const writeClosure = Effect.fn(function* writeClosure(root: string, derived: DerivedInputs) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, derived.closureFile);
  const written = yield* files.readFile(file);
  if (!Option.exists(written, (text) => text === derived.closure)) {
    yield* files.writeFile(file, derived.closure);
  }
  return derived.inputs;
});

/** @hime5 msch.derive.negation */
const NEGATION = "!";

/** @hime5 msch.derive.glob-pathspec */
const GLOB_PATHSPEC = ":(glob)";

/** @internal */
export const requestedFiles = Effect.fn(function* requestedFiles(
  root: string,
  extras: readonly string[],
) {
  const pathspecs = pipe(
    extras,
    Arr.filter((extra) => !Str.startsWith(NEGATION)(extra)),
    Arr.map((extra) => `${GLOB_PATHSPEC}${extra}`),
  );
  if (Arr.isReadonlyArrayEmpty(pathspecs)) {
    return [];
  }
  const files = yield* RepositoryFiles;
  const listed = yield* files.matchingFiles(root, pathspecs);
  const ignored = yield* files.ignoredFiles(root, pathspecs);
  return [...listed, ...ignored];
});

const inputsIn = Effect.fn(function* inputsIn(
  root: string,
  directory: string,
  extras: readonly string[],
) {
  const workspace = yield* Effect.promise(() => loadWorkspace(root));
  if (Option.isNone(workspace)) {
    return EVERY_READ;
  }
  const files = yield* RepositoryFiles;
  const scoped = scopedExtra(files.relative(root, directory));
  const requested = yield* requestedFiles(root, pipe(extras, Arr.map(scoped)));
  return yield* writeClosure(
    root,
    cargoInputsOf({ workspace: workspace.value, directory, extras, requested }),
  );
});

const deriveCargoInputs = Effect.fn(function* deriveCargoInputs({
  directory,
  extras = [],
}: CargoInputOptions) {
  const files = yield* RepositoryFiles;
  const absolute = files.resolve(directory);
  const roots = yield* rootsAbove(absolute);
  return yield* Option.match(sharedRoot(roots), {
    onNone: () => Effect.succeed(everyReadOutside(nestedIn(roots))),
    onSome: (found) => inputsIn(found, absolute, extras),
  });
});

export const cargoInputs = (options: CargoInputOptions): Promise<readonly CargoInput[]> =>
  Effect.runPromise(deriveCargoInputs(options).pipe(Effect.provide(nodeLayer)));

const deriveCrateNames = Effect.fn(function* deriveCrateNames(directory: string) {
  const files = yield* RepositoryFiles;
  const absolute = files.resolve(directory);
  const roots = yield* rootsAbove(absolute);
  const root = sharedRoot(roots);
  if (Option.isNone(root)) {
    return [];
  }
  const workspace = yield* Effect.promise(() => loadWorkspace(root.value));
  return Option.match(workspace, {
    onNone: (): readonly string[] => [],
    onSome: (found) => crateNamesOf(found, absolute),
  });
});

export const crateNames = (directory: string): Promise<readonly string[]> =>
  Effect.runPromise(deriveCrateNames(directory).pipe(Effect.provide(nodeLayer)));
