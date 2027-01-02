import { rustFileIn } from "@r_masseater/msch-workspace/rust-file";
import type { cratesIn } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, pipe } from "effect";

import { tableAt } from "./manifest-tables.ts";
import type { Table } from "./manifest-tables.ts";

type Crate = Effect.Success<ReturnType<typeof cratesIn>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.rust-allocator.rule */
const RULE: RuleName = "rust-allocator";

/** @hime5 msch.rust-allocator.file-start */
const FILE_START = 1;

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

/** @hime5 msch.rust-allocator.crate-manifest */
interface CrateManifest {
  readonly crate: Crate;
  readonly manifest: Table;
}

const problemFor = (crate: Crate, message: string): Problem => ({
  file: crate.manifest,
  line: FILE_START,
  column: FILE_START,
  rule: RULE,
  message,
});

const missingProblem = (crate: Crate): Problem =>
  problemFor(
    crate,
    `crate ${crate.name} builds a program or a loaded library with the allocator of the system, which is slower under parallel work. Add ${ALLOCATOR} to its dependencies and write #[global_allocator] static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc; in its crate root, or in a crate of this repository that it depends on.`,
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

const isLinked = ({ crate }: CrateManifest): boolean =>
  pipe(
    LINKED_KINDS,
    Arr.some((kind) => Arr.contains(crate.kinds, kind)),
  );

const dependenciesOf = ({ manifest }: CrateManifest): Table => tableAt(manifest, ["dependencies"]);

const bringsAllocator = (own: CrateManifest): boolean =>
  pipe(
    Rec.values(dependenciesOf(own)),
    Arr.flatMap(featuresOf),
    Arr.some((feature) => Arr.contains(FEATURES_WITH_AN_ALLOCATOR, feature)),
  );

const declaringCrates = Effect.fn(function* declaringCrates(
  root: string,
  manifests: readonly CrateManifest[],
) {
  const files = yield* RepositoryFiles;
  const read = yield* Effect.forEach(
    manifests,
    ({ crate }) =>
      pipe(
        replacesAllocator(root, crate),
        Effect.map((replaced) => ({ directory: files.dirname(crate.manifest), replaced })),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    read,
    Arr.filter(({ replaced }) => replaced),
    Arr.map(({ directory }) => directory),
  );
});

/** @internal */
export const allocatorProblems = Effect.fn(function* allocatorProblems(
  root: string,
  manifests: readonly CrateManifest[],
) {
  if (pipe(manifests, Arr.some(bringsAllocator))) {
    return [];
  }
  const files = yield* RepositoryFiles;
  const declaring = yield* declaringCrates(root, manifests);
  return pipe(
    manifests,
    Arr.filter(isLinked),
    Arr.flatMap((own) => {
      const { crate } = own;
      const linked = [files.dirname(crate.manifest), ...crate.pathDependencies];
      const loading = loadingProblems(crate, dependenciesOf(own));
      if (
        pipe(
          linked,
          Arr.some((directory) => Arr.contains(declaring, directory)),
        )
      ) {
        return loading;
      }
      return pipe(loading, Arr.prepend(missingProblem(crate)));
    }),
  );
});
