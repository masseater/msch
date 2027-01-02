import { NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { segments, toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

/** @hime5 msch.cargo-crates.separator */
const SEPARATOR = "/";

/** @hime5 msch.cargo-crates.success */
const SUCCESS = 0;

/** @hime5 msch.cargo-crates.crate-target */
const CrateTarget = Schema.Struct({ kind: Schema.Array(Schema.String) });

/** @hime5 msch.cargo-crates.crate-dependency */
const CrateDependency = Schema.Struct({ path: Schema.optional(Schema.String) });

/** @hime5 msch.cargo-crates.crate-entry */
const CrateEntry = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  manifest_path: Schema.String,
  targets: Schema.Array(CrateTarget),
  dependencies: Schema.Array(CrateDependency),
});

/** @hime5 msch.cargo-crates.crate-list */
const CrateList = Schema.fromJsonString(Schema.Struct({ packages: Schema.Array(CrateEntry) }));

const decodeCrateList = Schema.decodeUnknownEffect(CrateList);

/** @hime5 msch.cargo-crates.crate */
export interface Crate {
  readonly name: string;
  readonly version: string;
  readonly manifest: string;
  readonly kinds: readonly string[];
  readonly pathDependencies: readonly string[];
}

/** @hime5 msch.cargo-crates.last-segment */
const LAST_SEGMENT = 1;

const isInstalled = (manifestPath: string): boolean => {
  const parts = segments(toPosix(manifestPath));
  return Arr.contains(Arr.dropRight(parts, LAST_SEGMENT), NODE_MODULES_DIRECTORY);
};

const crateOf = (crate: typeof CrateEntry.Type): Crate => ({
  name: crate.name,
  version: crate.version,
  manifest: crate.manifest_path,
  kinds: pipe(
    crate.targets,
    Arr.flatMap(({ kind }) => kind),
    Arr.dedupe,
  ),
  pathDependencies: pipe(
    crate.dependencies,
    Arr.flatMap(({ path }) => Option.toArray(Option.fromUndefinedOr(path))),
  ),
});

/** @internal */
export const cratesIn = Effect.fn(function* cratesIn(root: string) {
  const handle = yield* ChildProcess.make(
    "cargo",
    ["metadata", "--no-deps", "--format-version", "1", "--offline"],
    { cwd: root, extendEnv: true, stdin: "ignore" },
  );
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
  const code = yield* handle.exitCode;
  if (code !== SUCCESS) {
    return [];
  }
  const list = yield* decodeCrateList(output);
  return pipe(
    list.packages,
    Arr.filter(({ manifest_path }) => !isInstalled(manifest_path)),
    Arr.map(crateOf),
  );
}, Effect.scoped);

/** @internal */
export const owningWorkspace =
  (directories: readonly string[]) =>
  (directory: string): Option.Option<string> => {
    const owners = pipe(
      directories,
      Arr.filter(
        (workspace) =>
          directory === workspace || Str.startsWith(`${workspace}${SEPARATOR}`)(directory),
      ),
    );
    return Arr.last(Arr.sort(owners, Str.Order));
  };
