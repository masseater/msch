import { layer as nodeServicesLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Order, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkDependencyAllowances } from "./dependency-allowances.ts";

/** @hime5 msch.test.dependency-allowances.lockfile */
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

/** @hime5 msch.test.dependency-allowances.app */
interface App {
  readonly config: string;
  readonly source: string;
}

const findingsOf = Effect.fn(function* findingsOf({ config, source }: App) {
  const files = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith({
    "package.json": '{ "name": "acme", "private": true }\n',
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "pnpm-lock.yaml": LOCKFILE,
    "apps/web/package.json":
      '{ "name": "web", "dependencies": { "@r_masseater/otel": "1.0.0" }, "devDependencies": { "@opentelemetry/api": "1.0.0", "miniflare": "4.0.0" } }\n',
    "apps/web/vite.config.ts": `export default { msch: {\n${config}\n} };\n`,
    "apps/web/src/app.test.ts": source,
  });
  const problems = yield* checkDependencyAllowances(root);
  const found = pipe(
    problems,
    Arr.map(({ rule, file, line }) => `${rule} ${files.relative(root, file)}:${String(line)}`),
  );
  return Arr.sort(found, Order.String);
});

/** @hime5 msch.test.dependency-allowances.imports-peer */
const IMPORTS_PEER = 'import { trace } from "@opentelemetry/api";\n\ntrace.disable();\n';

/** @hime5 msch.test.dependency-allowances.finds-unused */
const findsUnused = Effect.gen(function* findsUnused() {
  const found = yield* findingsOf({
    config:
      'devDependencies: { peers: {\nuse: ["instrumentation"] }, tests: { dependencies: [\n"miniflare",\n"vitest",\n] } },\ndependencies: { tests: { dependencies: [\n"miniflare"] } },',
    source: "export const app = 1;\n",
  });

  expect(found).toStrictEqual([
    "unused-dependency-allowance apps/web/vite.config.ts:3",
    "unused-dependency-allowance apps/web/vite.config.ts:5",
    "unused-dependency-allowance apps/web/vite.config.ts:8",
  ]);
});

/** @hime5 msch.test.dependency-allowances.reports-imports */
const reportsImports = Effect.gen(function* reportsImports() {
  const found = yield* findingsOf({
    config: 'devDependencies: { tests: { dependencies: ["miniflare"] } },',
    source: IMPORTS_PEER,
  });

  expect(found).toStrictEqual(["own-peer-import apps/web/src/app.test.ts:1"]);
});

/** @hime5 msch.test.dependency-allowances.keeps-used */
const keepsUsed = Effect.gen(function* keepsUsed() {
  const found = yield* findingsOf({
    config:
      'devDependencies: { tests: { use: ["instrumentation"], dependencies: ["miniflare"] } },',
    source: IMPORTS_PEER,
  });

  expect(found).toStrictEqual([]);
});

layer(Layer.mergeAll(fixtureLayer, nodeServicesLayer))("checkDependencyAllowances", (it) => {
  it.effect(
    "finds an allowance for a package that is missing, in another field or asked for as a peer",
    () => findsUnused,
  );

  it.effect("finds an import of a banned peer that no allowance names", () => reportsImports);

  it.effect("accepts an allowance for an imported peer and a declared package", () => keepsUsed);
});
