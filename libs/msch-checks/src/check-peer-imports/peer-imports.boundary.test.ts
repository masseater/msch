import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkPeerImports } from "./peer-imports.ts";

/** @hime5 msch.test.peer-imports.lockfile */
const LOCKFILE = `lockfileVersion: '9.0'

importers:
  apps/web:
    dependencies:
      '@r_masseater/otel':
        specifier: 1.0.0
        version: 1.0.0(@opentelemetry/api@1.0.0)

packages:
  '@r_masseater/otel@1.0.0':
    resolution: {integrity: sha512-aaaa}
    peerDependencies:
      '@opentelemetry/api': ^1.0.0

snapshots:
  '@r_masseater/otel@1.0.0(@opentelemetry/api@1.0.0)': {}
`;

/** @hime5 msch.test.peer-imports.api */
const API = "@opentelemetry/api";

const problemsOf = Effect.fn(function* problemsOf(source: string, banned: string) {
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "pnpm-lock.yaml": Str.replaceAll(API, banned)(LOCKFILE),
    "apps/web/package.json": `{ "name": "web", "dependencies": { "@r_masseater/otel": "1.0.0" }, "devDependencies": { "${banned}": "1.0.0" } }\n`,
    "apps/web/src/app.test.ts": source,
  });
  return { root, problems: yield* checkPeerImports(root) };
});

const findingsOf = Effect.fn(function* findingsOf(source: string) {
  const files = yield* RepositoryFiles;
  const { root, problems } = yield* problemsOf(source, API);
  return pipe(
    problems,
    Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
  );
});

/** @hime5 msch.test.peer-imports.reports-imports */
const reportsImports = Effect.gen(function* reportsImports() {
  const found = yield* findingsOf(
    'import { trace } from "@opentelemetry/api";\n\ntrace.disable();\n',
  );

  expect(found).toStrictEqual(["own-peer-import apps/web/src/app.test.ts:1"]);
});

/** @hime5 msch.test.peer-imports.accepts-installed */
const acceptsInstalled = Effect.gen(function* acceptsInstalled() {
  const found = yield* findingsOf("export const app = 1;\n");

  expect(found).toStrictEqual([]);
});

/** @hime5 msch.test.peer-imports.names-the-replacement */
const namesTheReplacement = Effect.gen(function* namesTheReplacement() {
  const { problems } = yield* problemsOf(
    'import { Miniflare } from "miniflare";\n\nexport const server = new Miniflare({});\n',
    "miniflare",
  );

  expect(
    pipe(
      problems,
      Arr.map(({ message }) => message),
    ),
  ).toStrictEqual([expect.stringContaining("Import @alchemy.run/cloudflare-runtime instead.")]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("checkPeerImports", (it) => {
  it.effect("finds an import of a banned package that only a peer needs", () => reportsImports);

  it.effect("names the package to import instead", () => namesTheReplacement);

  it.effect("accepts such a package that nothing imports", () => acceptsInstalled);
});
