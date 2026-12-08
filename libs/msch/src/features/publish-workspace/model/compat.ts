import { mustSucceed, outputOf } from "@r_masseater/node-repo/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/node-repo/kestrion";
import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { readVersionedPackageJson, writePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import type { PackageJsonFields } from "@r_masseater/node-repo/kestrion/npm";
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
  smokeTargetsOf,
  viteAliasOf,
} from "./compat-manifest.ts";
import type { CompatCase } from "./compat-manifest.ts";
import { checkPluginInstall } from "./compat-plugin.ts";
import { BIN_ARGUMENTS, CRASH, LOAD_FAILURE, loadsCleanly } from "./compat-start.ts";
import { tarballsFor, workspaceTarballs } from "./compat-workspace.ts";
import type { LocalPackage, Tarballs } from "./compat-workspace.ts";

/**
 * npm flags that skip the audit and funding notices during throwaway installs.
 * @hime5 msch.compat.install-flags
 */
const INSTALL_FLAGS = ["--no-audit", "--no-fund"];

/**
 * One permit, so only one workspace is built and packed at a time.
 * @hime5 msch.compat.single
 */
const SINGLE = 1;

/**
 * Inline module script that only imports the entry given on the command line, to prove it loads.
 * @hime5 msch.compat.import-only
 */
const IMPORT_ONLY = "await import(process.argv[1])";

/** JSON list of Node.js versions that npm reports as published. */
const Versions = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/**
 * Installs the newest Node.js release within a range into a directory and returns its version and
 * binary.
 */
const installedNode = Effect.fn("compat.node")(function* installedNode(
  directory: string,
  range: string,
) {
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

/** Peer dependencies and local tarballs a throwaway consumer project installs. */
interface Consumer {
  readonly peers: Readonly<Record<string, string>>;
  readonly tarballs: Tarballs;
}

/**
 * Builds the package.json of a throwaway consumer that installs the peers and the local tarballs,
 * overriding siblings to those tarballs.
 */
const consumerFields = ({ peers, tarballs }: Consumer): PackageJsonFields => ({
  private: true,
  type: "module",
  dependencies: {
    ...peers,
    ...pipe(
      tarballs,
      Rec.map((file) => `file:${file}`),
    ),
  },
  overrides: Rec.fromIterableWith(Rec.keys(tarballs), (sibling) => [sibling, `$${sibling}`]),
});

/**
 * Installs the vite package Vite+ aliases, so a consumer with Vite+ as a peer resolves vite like a
 * real project.
 */
const withViteOfVitePlus = Effect.fn("compat.vite")(function* withViteOfVitePlus(
  directory: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fileSystem.readFileString(
    path.join(directory, "node_modules", VITE_PLUS, PACKAGE_JSON_FILE),
  );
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

/** Creates and installs a throwaway consumer project for one compatibility case. */
const installedConsumer = Effect.fn("compat.consumer")(function* installedConsumer(
  root: string,
  consumer: Consumer,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = path.join(root, "consumer");
  yield* fileSystem.makeDirectory(directory, { recursive: true });
  yield* writePackageJson(directory, consumerFields(consumer));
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

/**
 * What a smoke run needs: the package, its compatibility case, the Node.js binary and the consumer
 * directory.
 */
interface Smoke {
  readonly manifest: VersionedPackageJson;
  readonly compat: CompatCase;
  readonly runtime: string;
  readonly consumer: string;
}

/** Entry points to import in a smoke run, none for the npx case that only runs binaries. */
const importsOf = (manifest: VersionedPackageJson, compat: CompatCase): readonly string[] => {
  if (compat.label === "npx") {
    return [];
  }
  return smokeTargetsOf(manifest).imports;
};

/**
 * Imports each entry and starts each binary of the package in the consumer, failing on a load error
 * or crash.
 */
const smoke = Effect.fn("compat.smoke")(function* smoke({
  manifest,
  compat,
  runtime,
  consumer,
}: Smoke) {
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

/** Package, local tarballs and compatibility case one check runs with. */
interface Run {
  readonly manifest: VersionedPackageJson;
  readonly local: readonly LocalPackage[];
  readonly compat: CompatCase;
}

/**
 * Installs the Node.js release and consumer of one compatibility case in a temporary directory and
 * smoke tests the package there.
 */
const runCase = Effect.fn("compat.case")(function* runCase({ manifest, local, compat }: Run) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const runtime = yield* installedNode(path.join(root, "runtime"), compat.node);
  const tarballs = tarballsFor(compat.peers)(local);
  const consumer = yield* installedConsumer(root, { peers: compat.peers, tarballs });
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

/**
 * Checks a workspace against every declared Node.js and peer range, packing under a shared
 * semaphore so parallel checks do not build at once.
 * @internal
 */
export const checkCompatPacking = Effect.fn("publish.compat")(function* checkCompatPacking(
  directory: string,
  packing: Semaphore.Semaphore,
) {
  const manifest = yield* readVersionedPackageJson(directory);
  const cases = compatCasesOf(manifest);
  if (Arr.isReadonlyArrayEmpty(cases)) {
    return yield* IncompatiblePackage.make({
      message: `${manifest.name} declares no engines.node, so there is no supported Node.js range to check`,
    });
  }
  const local = yield* workspaceTarballs(directory, manifest).pipe(
    Semaphore.withPermits(packing, SINGLE),
  );
  yield* Effect.forEach(cases, (compat) => runCase({ manifest, local, compat }), {
    concurrency: "unbounded",
    discard: true,
  });
  return yield* checkPluginInstall(directory, manifest, tarballsFor({})(local));
}, Effect.scoped);

/**
 * Checks one workspace's compatibility with its own packing lock.
 * @internal
 */
export const checkCompat = Effect.fn("publish.compatOne")(function* checkCompat(directory: string) {
  const packing = yield* Semaphore.make(SINGLE);
  return yield* checkCompatPacking(directory, packing);
});
