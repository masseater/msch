import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { mustSucceed } from "@r_masseater/node-repo/github-workflow";
import { readVersionedPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Record as Rec, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { compatCasesOf } from "./compat-manifest.ts";
import type { CompatCase } from "./compat-manifest.ts";
import { packedManifestOf } from "./compat-workspace.ts";
import type { LocalPackage } from "./compat-workspace.ts";

/** @hime5 msch.test.compat-workspace-boundary.timeout */
const TIMEOUT = 120_000;

/** @hime5 msch.test.compat-workspace-boundary.package */
const PACKAGE = "libs/a";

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
  yield* mustSucceed({ command: "vp", args: ["pm", "pack", "--out", tarball], cwd: directory });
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
    npx: {},
  });
  expect(peersByLabel(compatCasesOf(packed))).toStrictEqual({
    floor: { effect: "~4.1.0", "@fixture/b": "~0.5.0" },
    latest: { effect: "^4.1.0", "@fixture/b": "0.5.0" },
    npx: {},
  });
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("compat cases of a packed workspace", (it) => {
  it.effect(
    "carry the version a catalog: peer resolves to, which the source manifest leaves out",
    () => catalogPeersReachTheCases(),
    TIMEOUT,
  );
});
