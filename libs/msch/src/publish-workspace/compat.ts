import { mustSucceed, outputOf } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { installedPackageJson } from "@r_masseater/node-repo/kestrion/node";
import { readVersionedPackageJson, writePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
  Semaphore,
  pipe,
} from "effect";
import semver from "semver";

import {
  IncompatiblePackage,
  VITE_PLUS,
  compatCasesOf,
  consumerFieldsOf,
  smokeTargetsOf,
  viteAliasOf,
} from "./compat-manifest.ts";
import type { CompatCase, ConsumerSpec } from "./compat-manifest.ts";
import { checkPluginInstall } from "./compat-plugin.ts";
import { BIN_ARGUMENTS, CRASH, LOAD_FAILURE, loadsCleanly } from "./compat-start.ts";
import {
  packedManifestOf,
  standaloneTarballsFor,
  tarballsFor,
  workspaceTarballs,
} from "./compat-workspace.ts";
import type { LocalPackage, Tarballs } from "./compat-workspace.ts";

/** @hime5 msch.compat.install-flags */
const INSTALL_FLAGS = ["--no-audit", "--no-fund"];

/** @hime5 msch.compat.single */
const SINGLE = 1;

/** @hime5 msch.compat.import-only */
const IMPORT_ONLY = "await import(process.argv[1])";

/** @hime5 msch.compat.versions */
const Versions = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

const installedNode = Effect.fn(function* installedNode(directory: string, range: string) {
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  const listed = yield* outputOf({
    command: "npm",
    args: ["view", "node", "versions", "--json"],
    cwd: directory,
  });
  const versions = yield* Schema.decodeEffect(Versions)(listed);
  const version = yield* Effect.fromOption(
    Option.fromNullishOr(semver.maxSatisfying([...versions], range)),
  ).pipe(
    Effect.mapError(() =>
      IncompatiblePackage.make({ message: `No Node.js release satisfies ${range}` }),
    ),
  );
  yield* mustSucceed({
    command: "npm",
    args: ["install", ...INSTALL_FLAGS, `node@${version}`],
    cwd: directory,
  });
  return { version, binary: path.join(directory, "node_modules", "node", "bin", "node") };
});

const withViteOfVitePlus = Effect.fn(function* withViteOfVitePlus(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const manifest = yield* Effect.fromOption(installedPackageJson(VITE_PLUS, directory)).pipe(
    Effect.orDie,
  );
  const text = yield* fileSystem.readFileString(manifest);
  yield* Option.match(viteAliasOf(text), {
    onNone: () => Effect.void,
    onSome: (alias) =>
      mustSucceed({
        command: "npm",
        args: ["install", "--ignore-scripts", "--force", ...INSTALL_FLAGS, alias],
        cwd: directory,
      }),
  });
});

const installedConsumer = Effect.fn(function* installedConsumer(
  root: string,
  consumer: ConsumerSpec,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(root, "consumer");
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* writePackageJson(directory, consumerFieldsOf(consumer));
  yield* mustSucceed({
    command: "npm",
    args: ["install", "--ignore-scripts", ...INSTALL_FLAGS],
    cwd: directory,
  });
  if (Rec.has(consumer.peers, VITE_PLUS)) {
    yield* withViteOfVitePlus(directory);
  }
  return directory;
});

/** @hime5 msch.compat.smoke */
interface Smoke {
  readonly manifest: VersionedPackageJson;
  readonly compat: CompatCase;
  readonly runtime: string;
  readonly consumer: string;
}

const importsOf = (manifest: VersionedPackageJson, compat: CompatCase): readonly string[] => {
  if (compat.label === "npx") {
    return [];
  }
  return smokeTargetsOf(manifest).imports;
};

const smoke = Effect.fn(function* smoke({ manifest, compat, runtime, consumer }: Smoke) {
  const path = yield* Path.Path;
  const importer = ["--input-type=module", "-e", IMPORT_ONLY];
  const runs = pipe(
    smokeTargetsOf(manifest).bins,
    Arr.flatMap((file) =>
      pipe(
        BIN_ARGUMENTS,
        Arr.map((args) => [path.join(consumer, "node_modules", manifest.name, file), ...args]),
      ),
    ),
  );
  yield* Effect.forEach(
    importsOf(manifest, compat),
    (specifier) =>
      loadsCleanly({ runtime, consumer, failure: LOAD_FAILURE, args: [...importer, specifier] }),
    { concurrency: 1, discard: true },
  );
  yield* Effect.forEach(runs, (args) => loadsCleanly({ runtime, consumer, failure: CRASH, args }), {
    concurrency: 1,
    discard: true,
  });
});

/** @hime5 msch.compat.run */
interface Run {
  readonly manifest: VersionedPackageJson;
  readonly local: readonly LocalPackage[];
  readonly compat: CompatCase;
}

const tarballsForCase = ({ manifest, local, compat }: Run): Tarballs => {
  if (compat.label === "npx") {
    return standaloneTarballsFor(manifest.peerDependencies ?? {})(local);
  }
  return tarballsFor(compat.peers)(local);
};

const runCase = Effect.fn(function* runCase(run: Run) {
  const { manifest, compat } = run;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const runtime = yield* installedNode(path.join(root, "runtime"), compat.node);
  const tarballs = tarballsForCase(run);
  const consumer = yield* installedConsumer(root, {
    name: manifest.name,
    label: compat.label,
    peers: compat.peers,
    tarballs,
  });
  const peers = pipe(
    Rec.toEntries(compat.peers),
    Arr.map(([name, range]) => `${name}@${range}`),
    Arr.join(", "),
  );
  yield* Console.log(
    `${manifest.name} ${compat.label}: Node.js ${runtime.version}, peers ${peers}`,
  );
  yield* smoke({ manifest, compat, runtime: runtime.binary, consumer });
}, Effect.scoped);

/** @internal */
export const checkCompatPacking = Effect.fn(function* checkCompatPacking(
  directory: string,
  packing: Semaphore.Semaphore,
  alreadyBuilt: boolean,
) {
  const manifest = yield* readVersionedPackageJson(directory);
  if (Arr.isReadonlyArrayEmpty(compatCasesOf(manifest))) {
    return yield* IncompatiblePackage.make({
      message: `${manifest.name} declares no engines.node, so there is no supported Node.js range to check`,
    });
  }
  const local = yield* workspaceTarballs(directory, manifest, alreadyBuilt).pipe(
    Semaphore.withPermits(packing, SINGLE),
  );
  const packed = yield* packedManifestOf(local, manifest);
  const cases = compatCasesOf(packed);
  yield* Effect.forEach(cases, (compat) => runCase({ manifest, local, compat }), {
    concurrency: "unbounded",
    discard: true,
  });
  return yield* checkPluginInstall(directory, manifest, tarballsFor({})(local));
}, Effect.scoped);

/** @internal */
export const checkCompat = Effect.fn(function* checkCompat(
  directory: string,
  alreadyBuilt: boolean,
) {
  const packing = yield* Semaphore.make(SINGLE);
  return yield* checkCompatPacking(directory, packing, alreadyBuilt);
});
