import { layer } from "@effect/vitest";
import { typeScriptCompiler, withProject } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { publicEntryCheckIn } from "./public-entry-check.ts";

const stringifyUnknown = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** @hime5 msch.public-entry-check.test.inner */
const INNER = pipe(
  [
    "export interface Shape { readonly size: number }",
    "export type Name = string;",
    "export interface Register {}",
    'export const BRAND: "__WORKER_ENTRYPOINT_BRAND" = "__WORKER_ENTRYPOINT_BRAND";',
    "export interface Branded { [BRAND]: never }",
    "export interface JobsRpc extends Branded { readonly run: () => void }",
    "export const area = ({ size }: Shape): number => size;",
    "export const LIMIT = 3;",
    "export class Box {}",
    "",
  ],
  Arr.join("\n"),
);

const findingsFor = Effect.fn(function* findingsFor(entry: string) {
  const files = yield* RepositoryFiles;
  const tsconfig = yield* stringifyUnknown({
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "esnext",
      noEmit: true,
      skipLibCheck: true,
    },
    include: ["src"],
  });
  const root = yield* directoryWith({
    "package.json":
      '{ "name": "fixture", "type": "module", "exports": { ".": "./src/index.ts" }, "imports": { "#inner": "./src/inner.ts" } }',
    "tsconfig.json": tsconfig,
    "src/inner.ts": INNER,
    "src/augment.ts":
      'import "#inner";\ndeclare module "#inner" { interface Register { readonly app: string } }\n',
    "src/index.ts": entry,
  });
  const compiler = yield* typeScriptCompiler;
  const check = yield* publicEntryCheckIn(root);
  const found = yield* withProject({ compiler, root, generated: [], marker: "" })(
    files.join(root, "tsconfig.json"),
  )((project) =>
    Effect.sync(() =>
      pipe(
        project.sourceFiles,
        Arr.flatMap(check(project.checker)),
        Arr.map(({ message }) => pipe(message, Str.split(". "), Arr.headNonEmpty)),
      ),
    ),
  );
  return Option.getOrElse(found, (): readonly string[] => []);
}, Effect.scoped);

/** @hime5 msch.public-entry-check.test.allowed */
const allowsFunctionsAndTypesThatNoCallCarries = Effect.gen(
  function* allowsFunctionsAndTypesThatNoCallCarries() {
    const findings = yield* findingsFor(
      'export { area, type JobsRpc, type Register } from "#inner";\n',
    );

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 msch.public-entry-check.test.refused */
const refusesOtherTypesAndValues = Effect.gen(function* refusesOtherTypesAndValues() {
  const findings = yield* findingsFor(
    'export { Box, LIMIT, type Name, type Shape } from "#inner";\n',
  );

  expect(findings).toStrictEqual([
    "Box is not a function",
    "LIMIT is not a function",
    "Name is a type that callers can derive",
    "Shape is a type that callers can derive",
  ]);
});

layer(fixtureLayer)("publicEntryCheckIn", (it) => {
  it.effect(
    "allows functions, Worker contracts and augmented interfaces",
    () => allowsFunctionsAndTypesThatNoCallCarries,
  );

  it.effect("refuses other types, constants and classes", () => refusesOtherTypesAndValues);
});
