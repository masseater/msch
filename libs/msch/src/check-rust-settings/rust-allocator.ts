import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { rustFileIn } from "#/rust-file.ts";
import type { Crate } from "#/workspace/index.ts";

import { tableAt } from "./manifest-tables.ts";
import type { Table } from "./manifest-tables.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.rust-allocator.rule */
const RULE: RuleName = "rust-allocator";

/** @hime5 msch.rust-allocator.first */
const FIRST = 1;

/** @hime5 msch.rust-allocator.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.rust-allocator.program */
const PROGRAM = "bin";

/** @hime5 msch.rust-allocator.library */
const LOADED_LIBRARY = "cdylib";

/** @hime5 msch.rust-allocator.linked-kinds */
const LINKED_KINDS = [PROGRAM, LOADED_LIBRARY];

/** @hime5 msch.rust-allocator.allocator */
const ALLOCATOR = "mimalloc";

/** @hime5 msch.rust-allocator.loaded-feature */
const LOADED_FEATURE = "local_dynamic_tls";

/** @hime5 msch.rust-allocator.features-with-an-allocator */
const FEATURES_WITH_AN_ALLOCATOR = ["assert_process_allocs"];

const decodeFeatures = Schema.decodeUnknownOption(
  Schema.Struct({ features: Schema.Array(Schema.String) }),
);

const featuresOf = (dependency: unknown): readonly string[] =>
  pipe(
    decodeFeatures(dependency),
    Option.map(({ features }) => features),
    Option.getOrElse((): readonly string[] => []),
  );

const problemFor = (crate: Crate, message: string): Problem => ({
  file: crate.manifest,
  line: FIRST,
  column: FIRST,
  rule: RULE,
  message,
});

const missingProblem = (crate: Crate): Problem =>
  problemFor(
    crate,
    `crate ${crate.name} builds a program or a loaded library with the allocator of the system, which is slower under parallel work. Add ${ALLOCATOR} to its dependencies and write #[global_allocator] static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc; in its crate root.`,
  );

const loadingProblems = (crate: Crate, dependencies: Table): readonly Problem[] =>
  pipe(
    Rec.get(dependencies, ALLOCATOR),
    Option.filter(
      (dependency) =>
        Arr.contains(crate.kinds, LOADED_LIBRARY) &&
        !Arr.contains(featuresOf(dependency), LOADED_FEATURE),
    ),
    Option.toArray,
    Arr.map(() =>
      problemFor(
        crate,
        `crate ${crate.name} is loaded into a running process, where ${ALLOCATOR} without the feature ${LOADED_FEATURE} can fail with "cannot allocate memory in static TLS block". Add the feature.`,
      ),
    ),
  );

const replacesAllocator = Effect.fn(function* replacesAllocator(root: string, crate: Crate) {
  const files = yield* RepositoryFiles;
  const directory = files.relative(root, files.dirname(crate.manifest));
  const sources = yield* files.matchingFiles(root, [files.join(directory, "src/*.rs")]);
  const parsed = yield* Effect.forEach(sources, (name) => rustFileIn(files.join(root, name)), {
    concurrency: READ_CONCURRENCY,
  });
  return pipe(
    Arr.getSomes(parsed),
    Arr.some((file) => file.replacesAllocator),
  );
});

const needsAllocator = (crate: Crate, dependencies: Table): boolean =>
  pipe(
    LINKED_KINDS,
    Arr.some((kind) => Arr.contains(crate.kinds, kind)),
  ) &&
  !pipe(
    Rec.values(dependencies),
    Arr.flatMap(featuresOf),
    Arr.some((feature) => Arr.contains(FEATURES_WITH_AN_ALLOCATOR, feature)),
  );

/** @internal */
export const allocatorProblems = Effect.fn(function* allocatorProblems(
  root: string,
  crate: Crate,
  manifest: Table,
) {
  const dependencies = tableAt(manifest, ["dependencies"]);
  if (!needsAllocator(crate, dependencies)) {
    return [];
  }
  const loading = loadingProblems(crate, dependencies);
  const replaced = yield* replacesAllocator(root, crate);
  if (replaced) {
    return loading;
  }
  return [missingProblem(crate), ...loading];
});
