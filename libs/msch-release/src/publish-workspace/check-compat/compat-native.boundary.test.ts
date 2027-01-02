import { arch, platform } from "node:os";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { readVersionedPackageJson } from "@r_masseater/pnpm-files/npm";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { hostAddonOf } from "#/publish-workspace/build-natives/index.ts";
import { filesIn, pack, unpacked } from "#/publish-workspace/pack-package/index.ts";

import { nativeTarballs } from "./compat-native.ts";
import type { Outputs } from "./compat-native.ts";

/** @hime5 msch.test.compat-native-boundary.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.compat-native-boundary.package */
const PACKAGE = "libs/addon";

/** @hime5 msch.test.compat-native-boundary.host */
const HOST = `${platform()}-${arch()}`;

/** @hime5 msch.test.compat-native-boundary.host-target */
const HOST_TARGET = `${HOST}-gnu`;

/** @hime5 msch.test.compat-native-boundary.foreign-target */
const FOREIGN_TARGET = "aix-ppc64-gnu";

/** @hime5 msch.test.compat-native-boundary.package-name */
const NAME = "@fixture/addon";

/** @hime5 msch.test.compat-native-boundary.host-file */
const HOST_FILE = `addon.${HOST_TARGET}.node`;

/** @hime5 msch.test.compat-native-boundary.foreign-file */
const FOREIGN_FILE = `addon.${FOREIGN_TARGET}.node`;

/** @hime5 msch.test.compat-native-boundary.separate */
const SEPARATE = ["dist"];

/** @hime5 msch.test.compat-native-boundary.bundled */
const BUNDLED = ["dist", "native/release"];

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.test.compat-native-boundary.workspace */
interface Workspace {
  readonly files: readonly string[];
  readonly targets: readonly string[];
  readonly executable?: boolean;
}

const nativeWorkspace = Effect.fn(function* nativeWorkspace({
  files,
  targets,
  executable,
}: Workspace) {
  const source = yield* encodeJson({
    name: NAME,
    version: "1.2.3",
    type: "module",
    license: "MIT",
    files,
    native: { binary: "addon", targets, executable },
  });
  return {
    "package.json": '{"name":"fixture","private":true}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    [`${PACKAGE}/package.json`]: source,
    [`${PACKAGE}/dist/index.mjs`]: "export const addon = 1;\n",
    [`${PACKAGE}/native/${HOST_FILE}`]: "dev\n",
    [`${PACKAGE}/native/release/${HOST_FILE}`]: "release\n",
    [`${PACKAGE}/native/release/${FOREIGN_FILE}`]: "foreign release\n",
  };
});

const addonsIn = Effect.fn(function* addonsIn(tarball: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const into = yield* fileSystem.makeTempDirectoryScoped();
  const root = yield* unpacked(tarball, into);
  const files = yield* filesIn(tarball);
  const addons = pipe(files, Arr.filter(Str.endsWith(".node")));
  const read = yield* Effect.forEach(
    addons,
    (file) =>
      fileSystem
        .readFileString(path.join(root, file))
        .pipe(Effect.map((text): readonly [string, string] => [file, text])),
    { concurrency: 1 },
  );
  return Rec.fromEntries(read);
});

const packedWith = Effect.fn(function* packedWith(workspace: Workspace, outputs: Outputs) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fixture = yield* nativeWorkspace(workspace);
  const root = yield* directoryWith(fixture);
  const directory = path.join(root, PACKAGE);
  const manifest = yield* readVersionedPackageJson(directory);
  const tarball = yield* pack(directory);
  const entries = yield* nativeTarballs({ directory, manifest, tarball }, outputs);
  const separate = yield* Effect.forEach(
    entries,
    ([name, packed]) =>
      addonsIn(packed).pipe(Effect.map((addons): readonly [string, unknown] => [name, addons])),
    { concurrency: 1 },
  );
  return {
    own: yield* addonsIn(tarball),
    separate: Rec.fromEntries(separate),
    addon: hostAddonOf(manifest),
    wrote: yield* fileSystem.exists(path.join(directory, "npm")),
    kept: yield* fileSystem.readFileString(path.join(directory, "native/release", HOST_FILE)),
  };
});

const hostTargetIsPackedApart = Effect.fn(function* hostTargetIsPackedApart() {
  const workspace = { files: SEPARATE, targets: [FOREIGN_TARGET, HOST_TARGET] };
  const built = yield* packedWith(workspace, "built");
  const released = yield* packedWith(workspace, "released");
  const name = `${NAME}-${HOST_TARGET}`;
  const same = { own: {}, addon: Option.some(name), wrote: false, kept: "release\n" };

  expect({ built, released }).toStrictEqual({
    built: { ...same, separate: { [name]: { [HOST_FILE]: "dev\n" } } },
    released: { ...same, separate: { [name]: { [HOST_FILE]: "release\n" } } },
  });
});

const hostTargetIsPutIntoTheBundle = Effect.fn(function* hostTargetIsPutIntoTheBundle() {
  const workspace = { files: BUNDLED, targets: [FOREIGN_TARGET, HOST_TARGET] };
  const built = yield* packedWith(workspace, "built");
  const released = yield* packedWith(workspace, "released");
  const same = {
    separate: {},
    addon: Option.some(`${NAME}/native/${HOST_FILE}`),
    wrote: false,
    kept: "release\n",
  };

  expect({ built, released }).toStrictEqual({
    built: { ...same, own: { [`native/release/${HOST_FILE}`]: "dev\n" } },
    released: {
      ...same,
      own: {
        [`native/release/${HOST_FILE}`]: "release\n",
        [`native/release/${FOREIGN_FILE}`]: "foreign release\n",
      },
    },
  });
});

const addonOf = Effect.fn(function* addonOf(workspace: Workspace) {
  const path = yield* Path.Path;
  const fixture = yield* nativeWorkspace(workspace);
  const root = yield* directoryWith(fixture);
  const manifest = yield* readVersionedPackageJson(path.join(root, PACKAGE));
  return hostAddonOf(manifest);
});

const targetsWithoutAnAbiAreFound = Effect.fn(function* targetsWithoutAnAbiAreFound() {
  const addon = yield* addonOf({ files: BUNDLED, targets: [HOST] });

  expect(addon).toStrictEqual(Option.some(`${NAME}/native/addon.${HOST}.node`));
});

const executablesAreNotRequired = Effect.fn(function* executablesAreNotRequired() {
  const addon = yield* addonOf({ files: SEPARATE, targets: [HOST_TARGET], executable: true });

  expect(addon).toStrictEqual(Option.none());
});

const foreignTargetsPackNothing = Effect.fn(function* foreignTargetsPackNothing() {
  const { separate, addon } = yield* packedWith(
    { files: SEPARATE, targets: [FOREIGN_TARGET] },
    "built",
  );

  expect({ separate, addon }).toStrictEqual({ separate: {}, addon: Option.none() });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))(
  "the native add-on of a packed workspace",
  (it) => {
    it.effect(
      "is a package of its own, from the release build only while publishing",
      () => hostTargetIsPackedApart(),
      TIMEOUT,
    );

    it.effect(
      "replaces the release builds inside a package that ships them, except while publishing",
      () => hostTargetIsPutIntoTheBundle(),
      TIMEOUT,
    );

    it.effect(
      "is found for a target without an ABI, such as darwin-arm64",
      () => targetsWithoutAnAbiAreFound(),
      TIMEOUT,
    );

    it.effect(
      "is nothing to require when the binary is an executable",
      () => executablesAreNotRequired(),
      TIMEOUT,
    );

    it.effect(
      "is left out when the manifest has no target for this host",
      () => foreignTargetsPackNothing(),
      TIMEOUT,
    );
  },
);
