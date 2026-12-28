import { layer } from "@effect/vitest";
import { typeScriptCompiler, withProject } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";
import { expect } from "vite-plus/test";

import { namespaceDestructuringIn } from "./namespace-destructuring.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.namespace-destructuring.test.library */
const LIBRARY = {
  "node_modules/library/package.json": '{ "name": "library", "types": "index.d.ts" }',
  "node_modules/library/index.d.ts":
    'export * as Schema from "./schema.js";\nexport declare const env: { readonly HOME: string };\n',
  "node_modules/library/schema.d.ts":
    "export declare const Finite: number;\nexport type Span = number;\n",
};

const findingsFor = Effect.fn(function* findingsFor(source: string) {
  const files = yield* RepositoryFiles;
  const tsconfig = yield* stringifyUnknown({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      noEmit: true,
    },
    include: ["src"],
  });
  const root = yield* directoryWith({
    ...LIBRARY,
    "package.json": '{ "name": "fixture" }',
    "tsconfig.json": tsconfig,
    "src/local.ts": "export const Local = { size: 1 };\n",
    "src/use.ts": source,
  });
  const compiler = yield* typeScriptCompiler;
  const found = yield* withProject({ compiler, root, generated: [], marker: "" })(
    files.join(root, "tsconfig.json"),
  )(({ checker, sourceFiles }) =>
    Effect.sync(() =>
      pipe(
        sourceFiles,
        Arr.flatMap(namespaceDestructuringIn(checker)),
        Arr.map((problem) => `${files.relative(root, problem.file)}:${String(problem.line)}`),
      ),
    ),
  );
  return Option.getOrElse(found, (): readonly string[] => []);
}, Effect.scoped);

/** @hime5 msch.namespace-destructuring.test.reports-packages */
const reportsDestructuredPackageImports = Effect.gen(function* reportsDestructuredPackageImports() {
  const findings = yield* findingsFor(
    pipe(
      [
        'import { Schema } from "library";',
        'import * as Path from "node:path";',
        "const { Finite } = Schema;",
        "export const { join } = Path;",
        "export const number = Finite;",
        "",
      ],
      Arr.join("\n"),
    ),
  );

  expect(findings).toStrictEqual(["src/use.ts:3", "src/use.ts:4"]);
});

/** @hime5 msch.namespace-destructuring.test.keeps-values */
const keepsMemberAccessAndValues = Effect.gen(function* keepsMemberAccessAndValues() {
  const findings = yield* findingsFor(
    pipe(
      [
        'import { env, Schema } from "library";',
        'import type { Schema as Types } from "library";',
        'import { Local } from "./local.ts";',
        "const { size } = Local;",
        "const { HOME } = env;",
        "const settings = { width: 1 };",
        "const { width } = settings;",
        "export const number = Schema.Finite;",
        "export const total = size + width;",
        "export const home = HOME;",
        "export type Span = Types.Span;",
        "",
      ],
      Arr.join("\n"),
    ),
  );

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("namespace-destructuring", (it) => {
  it.effect("reports destructured package imports", () => reportsDestructuredPackageImports);

  it.effect(
    "keeps member access, local objects and package exports that are plain values",
    () => keepsMemberAccessAndValues,
  );
});
