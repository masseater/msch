import { arch, platform } from "node:os";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, FileSystem, Layer, Path, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { nativeTarballs } from "./compat-native.ts";
import { nativeFileOf } from "./platforms.ts";
import type { NativePackage } from "./platforms.ts";
import { unpacked } from "./plugin-lock.ts";

/** @hime5 msch.test.compat-native-boundary.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.compat-native-boundary.package */
const PACKAGE = "libs/addon";

/** @hime5 msch.test.compat-native-boundary.host-target */
const HOST_TARGET = `${platform()}-${arch()}-gnu`;

/** @hime5 msch.test.compat-native-boundary.foreign-target */
const FOREIGN_TARGET = "aix-ppc64-gnu";

/** @hime5 msch.test.compat-native-boundary.native */
const NATIVE: NativePackage = {
  name: "@fixture/addon",
  version: "1.2.3",
  binary: "addon",
  target: HOST_TARGET,
  executable: true,
};

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const nativeWorkspace = Effect.fn(function* nativeWorkspace(targets: readonly string[]) {
  const source = yield* encodeJson({
    name: NATIVE.name,
    version: NATIVE.version,
    type: "module",
    license: "MIT",
    native: { binary: NATIVE.binary, targets, executable: true },
  });
  return {
    "package.json": '{"name":"fixture","private":true}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    [`${PACKAGE}/package.json`]: source,
    [`${PACKAGE}/native/${nativeFileOf(NATIVE)}`]: "binary\n",
  };
});

const packedNative = Effect.fn(function* packedNative(targets: readonly string[]) {
  const path = yield* Path.Path;
  const fixture = yield* nativeWorkspace(targets);
  const root = yield* directoryWith(fixture);
  const directory = path.join(root, PACKAGE);
  const manifest = yield* readVersionedPackageJson(directory);
  const entries = yield* nativeTarballs(directory, manifest, true);
  return { directory, entries };
});

const binaryIn = Effect.fn(function* binaryIn(tarball: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const into = yield* fileSystem.makeTempDirectoryScoped();
  const root = yield* unpacked(tarball, into);
  return yield* fileSystem.readFileString(path.join(root, nativeFileOf(NATIVE)));
});

const hostTargetIsPackedFromABuiltBinary = Effect.fn(
  function* hostTargetIsPackedFromABuiltBinary() {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { directory, entries } = yield* packedNative([FOREIGN_TARGET, HOST_TARGET]);
    const binaries = yield* Effect.forEach(entries, ([, tarball]) => binaryIn(tarball), {
      concurrency: 1,
    });
    const names = pipe(
      entries,
      Arr.map(([name]) => name),
    );
    const wroteIntoWorkspace = yield* fileSystem.exists(path.join(directory, "npm"));

    expect(names).toStrictEqual([`${NATIVE.name}-${HOST_TARGET}`]);
    expect(binaries).toStrictEqual(["binary\n"]);
    expect(wroteIntoWorkspace).toBe(false);
  },
);

const foreignTargetsPackNothing = Effect.fn(function* foreignTargetsPackNothing() {
  const { entries } = yield* packedNative([FOREIGN_TARGET]);

  expect(entries).toStrictEqual([]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))(
  "native tarballs of a built workspace",
  (it) => {
    it.effect(
      "pack the host target from the built binary without writing into the workspace",
      () => hostTargetIsPackedFromABuiltBinary(),
      TIMEOUT,
    );

    it.effect(
      "stay empty when the manifest has no target for this host",
      () => foreignTargetsPackNothing(),
      TIMEOUT,
    );
  },
);
