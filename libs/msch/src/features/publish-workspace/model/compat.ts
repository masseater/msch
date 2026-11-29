import { mustSucceed, outputOf } from "@r_masseater/masseater-utils/github-workflow";
import type { VersionedPackageJson } from "@r_masseater/masseater-utils/kestrion";
import { PACKAGE_JSON_FILE } from "@r_masseater/masseater-utils/kestrion";
import {
  readVersionedPackageJson,
  writePackageJson,
} from "@r_masseater/masseater-utils/kestrion/npm";
import type { PackageJsonFields } from "@r_masseater/masseater-utils/kestrion/npm";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Schema,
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
import { tarballsFor, workspaceTarballs } from "./compat-workspace.ts";
import type { LocalPackage, Tarballs } from "./compat-workspace.ts";

const INSTALL_FLAGS = ["--no-audit", "--no-fund"];

const NOT_LOADED = String.raw`ERR_(MODULE_NOT_FOUND|PACKAGE_|INVALID_PACKAGE|UNKNOWN_FILE|UNSUPPORTED_DIR|REQUIRE_ESM)|SyntaxError`;

/** @internal */
export const LOAD_FAILURE = `/${NOT_LOADED}/u`;

/** @internal */
export const CRASH = String.raw`/${NOT_LOADED}|\n\s+at\s.+:\d+:\d+/u`;

const BIN_ARGUMENTS: readonly (readonly string[])[] = [["--help"], ["--compat-unknown-flag"]];

const IMPORT_ONLY = "await import(process.argv[1])";

const spawnChecked = (failure: string): string =>
  `import { spawnSync } from "node:child_process"; const { stderr } = spawnSync(process.execPath, process.argv.slice(1), { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: 60000 }); if (${failure}.test(stderr)) { process.stderr.write(stderr); process.exit(1); }`;

const Versions = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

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

interface Consumer {
  readonly peers: Readonly<Record<string, string>>;
  readonly tarballs: Tarballs;
}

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

interface Started {
  readonly runtime: string;
  readonly consumer: string;
  readonly failure: string;
  readonly args: readonly string[];
}

const loadsCleanly = ({
  runtime,
  consumer,
  failure,
  args,
}: Started): ReturnType<typeof mustSucceed> =>
  mustSucceed({
    command: runtime,
    args: ["--input-type=module", "-e", spawnChecked(failure), "--", ...args],
    cwd: consumer,
  });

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

interface Run {
  readonly manifest: VersionedPackageJson;
  readonly local: readonly LocalPackage[];
  readonly compat: CompatCase;
}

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

/** @internal */
export const checkCompat = Effect.fn("publish.compat")(function* checkCompat(directory: string) {
  const manifest = yield* readVersionedPackageJson(directory);
  const cases = compatCasesOf(manifest);
  if (Arr.isReadonlyArrayEmpty(cases)) {
    return yield* IncompatiblePackage.make({
      message: `${manifest.name} declares no engines.node, so there is no supported Node.js range to check`,
    });
  }
  const local = yield* workspaceTarballs(directory, manifest);
  return yield* Effect.forEach(cases, (compat) => runCase({ manifest, local, compat }), {
    concurrency: 1,
    discard: true,
  });
}, Effect.scoped);
