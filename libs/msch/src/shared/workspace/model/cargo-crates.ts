import { Array as Arr, Effect, Option, Schema, Stream, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

/**
 * Separates the parts of a path.
 * @hime5 msch.cargo-crates.separator
 */
const SEPARATOR = "/";

/**
 * Exit code of a cargo run that worked.
 * @hime5 msch.cargo-crates.success
 */
const SUCCESS = 0;

/** Shape of a crate target, read for its kinds. */
const CrateTarget = Schema.Struct({ kind: Schema.Array(Schema.String) });

/** Shape of a crate dependency, read for its local path. */
const CrateDependency = Schema.Struct({ path: Schema.optional(Schema.String) });

/** Shape of one crate in cargo metadata. */
const CrateEntry = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  manifest_path: Schema.String,
  targets: Schema.Array(CrateTarget),
  dependencies: Schema.Array(CrateDependency),
});

/** Shape of the cargo metadata output. */
const CrateList = Schema.fromJsonString(Schema.Struct({ packages: Schema.Array(CrateEntry) }));

/** Reads the cargo metadata output. */
const decodeCrateList = Schema.decodeUnknownEffect(CrateList);

/**
 * A Rust crate of the repository with its version, manifest, target kinds and local dependencies.
 */
export interface Crate {
  readonly name: string;
  readonly version: string;
  readonly manifest: string;
  readonly kinds: readonly string[];
  readonly pathDependencies: readonly string[];
}

/**
 * Recognizes crates that come from installed npm packages rather than the repository.
 * @hime5 msch.cargo-crates.installed
 */
const INSTALLED = /[\\/]node_modules[\\/]/u;

/** Reads the fields of a crate that the checks use. */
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

/**
 * Lists the Rust crates of the repository through cargo metadata.
 * @internal
 */
export const cratesIn = Effect.fn("cratesIn")(function* cratesIn(root: string) {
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
    Arr.filter(({ manifest_path }) => !INSTALLED.test(manifest_path)),
    Arr.map(crateOf),
  );
}, Effect.scoped);

/**
 * Finds the deepest workspace that contains a directory.
 * @internal
 */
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
