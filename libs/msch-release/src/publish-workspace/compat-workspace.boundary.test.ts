import { arch, platform } from "node:os";

import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import { readVersionedPackageJson } from "@r_masseater/kestrion/npm";
import { run } from "@r_masseater/node-repo/process";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Record as Rec, Schema, pipe } from "effect";

import { compatCasesOf } from "./compat-manifest.ts";
import type { CompatCase } from "./compat-manifest.ts";
import { packedManifestOf, workspaceTarballs } from "./compat-workspace.ts";
import type { LocalPackage } from "./compat-workspace.ts";

/** @hime5 msch.test.compat-workspace-boundary.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.compat-workspace-boundary.package */
const PACKAGE = "libs/a";

/** @hime5 msch.test.compat-workspace-boundary.host-target */
const HOST_TARGET = `${platform()}-${arch()}-gnu`;

/** @hime5 msch.test.compat-workspace-boundary.addon */
const ADDON = `native/addon.${HOST_TARGET}.node`;

/** @hime5 msch.test.compat-workspace-boundary.release-addon */
const RELEASE_ADDON = `native/release/addon.${HOST_TARGET}.node`;

/** @hime5 msch.test.compat-workspace-boundary.build-addon */
const BUILD_ADDON = `import { writeFileSync } from "node:fs";

writeFileSync("${ADDON}", "built here\\n");
`;

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const catalogWorkspace = Effect.fn(function* catalogWorkspace() {
  const source = yield* encodeJson({
    name: "@fixture/a",
    version: "1.2.3",
    type: "module",
    engines: { node: ">=26" },
    peerDependencies: { effect: "catalog:", "@fixture/b": "workspace:*" },
    exports: { ".": "./index.mjs" },
  });
  const sibling = yield* encodeJson({ name: "@fixture/b", version: "0.5.0", type: "module" });
  return {
    "package.json": '{"name":"fixture","private":true}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\ncatalog:\n  effect: ^4.1.0\n",
    [`${PACKAGE}/package.json`]: source,
    [`${PACKAGE}/index.mjs`]: "export default 1;\n",
    "libs/b/package.json": sibling,
  };
});

const packedOver = Effect.fn(function* packedOver() {
  const repositoryFiles = yield* RepositoryFiles;
  const fixture = yield* catalogWorkspace();
  const root = yield* directoryWith(fixture);
  const directory = repositoryFiles.join(root, PACKAGE);
  const tarball = repositoryFiles.join(root, "a.tgz");
  yield* run("vp", ["pm", "pack", "--out", tarball], { cwd: directory, show: true });
  const source = yield* readVersionedPackageJson(directory);
  const local: readonly LocalPackage[] = [
    {
      name: source.name,
      version: source.version,
      tarballs: { [source.name]: tarball },
      required: true,
    },
  ];
  const packed = yield* packedManifestOf(local, source);
  return { source, packed };
});

const addonWorkspaces = Effect.fn(function* addonWorkspaces() {
  const shared = {
    type: "module",
    files: ["dist"],
    scripts: { build: "node --version", native: "node native.mjs" },
    native: { binary: "addon", targets: [HOST_TARGET] },
  };
  const source = yield* encodeJson({
    ...shared,
    name: "@fixture/a",
    version: "1.2.3",
    dependencies: { "@fixture/b": "workspace:*" },
  });
  const dependency = yield* encodeJson({ ...shared, name: "@fixture/b", version: "0.5.0" });
  return {
    "package.json": '{"name":"fixture","private":true}\n',
    "pnpm-workspace.yaml": "packages:\n  - libs/*\n",
    [`${PACKAGE}/package.json`]: source,
    [`${PACKAGE}/native.mjs`]: BUILD_ADDON,
    [`${PACKAGE}/${RELEASE_ADDON}`]: "release\n",
    "libs/b/package.json": dependency,
    "libs/b/native.mjs": BUILD_ADDON,
    [`libs/b/${RELEASE_ADDON}`]: "release\n",
  };
});

const addonIn = Effect.fn(function* addonIn({ name, tarballs }: LocalPackage) {
  const tarball = yield* Effect.fromOption(Rec.get(tarballs, `${name}-${HOST_TARGET}`));
  const file = `package/addon.${HOST_TARGET}.node`;
  const text = yield* run("tar", ["-xzOf", tarball, file]);
  const entry: readonly [string, string] = [name, text];
  return entry;
});

const onlyThePublishedPackageShipsItsRelease = Effect.fn(
  function* onlyThePublishedPackageShipsItsRelease() {
    const repositoryFiles = yield* RepositoryFiles;
    const fixture = yield* addonWorkspaces();
    const root = yield* directoryWith(fixture);
    const directory = repositoryFiles.join(root, PACKAGE);
    const manifest = yield* readVersionedPackageJson(directory);
    const local = yield* workspaceTarballs(directory, manifest, "released");
    const addons = yield* Effect.forEach(local, addonIn, { concurrency: 1 });

    expect(Rec.fromEntries(addons)).toStrictEqual({
      "@fixture/a": "release",
      "@fixture/b": "built here",
    });
  },
);

const peersByLabel = (cases: readonly CompatCase[]): Readonly<Record<string, unknown>> =>
  pipe(
    cases,
    Arr.map(({ label, peers }): readonly [string, unknown] => [label, peers]),
    Rec.fromEntries,
  );

const catalogPeersReachTheCases = Effect.fn(function* catalogPeersReachTheCases() {
  const { source, packed } = yield* packedOver();

  expect(peersByLabel(compatCasesOf(source))).toStrictEqual({
    floor: {},
    latest: { effect: "catalog:", "@fixture/b": "workspace:*" },
  });
  expect(peersByLabel(compatCasesOf(packed))).toStrictEqual({
    floor: { effect: "~4.1.0", "@fixture/b": "~0.5.0" },
    latest: { effect: "^4.1.0", "@fixture/b": "~0.5.0" },
  });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the packed workspaces", (it) => {
  it.effect(
    "hold the release add-on of the package to publish and a new build of its dependencies",
    () => onlyThePublishedPackageShipsItsRelease(),
    TIMEOUT,
  );

  it.effect(
    "tell the version a catalog: peer resolves to, which the source manifest leaves out",
    () => catalogPeersReachTheCases(),
    TIMEOUT,
  );
});
