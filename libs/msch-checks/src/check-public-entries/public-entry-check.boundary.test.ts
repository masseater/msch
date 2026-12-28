import { layer } from "@effect/vitest";
import { typeScriptCompiler, withProject } from "@r_masseater/repo-kit/project";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { publicEntryCheckIn } from "./public-entry-check.ts";
import { withoutDataPackageValues } from "./public-entry-names.ts";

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
    'export const task: { readonly "~effect/Effect": 1 } = { "~effect/Effect": 1 };',
    'export const live: { readonly "~effect/Layer": 1 } = { "~effect/Layer": 1 };',
    "export class Box {}",
    "",
  ],
  Arr.join("\n"),
);

const findingsFor = Effect.fn(function* findingsFor(
  entry: string,
  bundled: readonly string[] = [],
) {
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
  const workspaces = yield* directoryWith({
    "entry/package.json":
      '{ "name": "fixture", "type": "module", "exports": { ".": "./src/index.ts" }, "imports": { "#inner": "./src/inner.ts" } }',
    "entry/tsconfig.json": tsconfig,
    "entry/src/inner.ts": INNER,
    "entry/src/augment.ts":
      'import "#inner";\ndeclare module "#inner" { interface Register { readonly app: string } }\n',
    "entry/src/index.ts": entry,
    "bundled/index.ts": INNER,
  });
  const root = files.join(workspaces, "entry");
  const compiler = yield* typeScriptCompiler;
  const check = yield* publicEntryCheckIn(
    root,
    pipe(
      bundled,
      Arr.map((directory) => files.join(workspaces, directory)),
    ),
  );
  const found = yield* withProject({ compiler, root, generated: [], marker: "" })(
    files.join(root, "tsconfig.json"),
  )((project) =>
    Effect.sync(() =>
      pipe(
        project.sourceFiles,
        Arr.flatMap(check(project.checker)),
        withoutDataPackageValues,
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
      'export { area, live, task, type JobsRpc, type Register } from "#inner";\nexport default { rules: [] };\n',
    );

    expect(findings).toStrictEqual([]);
  },
);

/** @hime5 msch.public-entry-check.test.refused */
const refusesOtherTypesAndValues = Effect.gen(function* refusesOtherTypesAndValues() {
  const findings = yield* findingsFor(
    'export { area, Box, LIMIT, type Name, type Shape } from "#inner";\n',
  );

  expect(findings).toStrictEqual([
    "Box is not a function, an Effect or a Layer",
    "LIMIT is not a function, an Effect or a Layer",
    "Name is a type that callers can derive",
    "Shape is a type that callers can derive",
  ]);
});

/** @hime5 msch.public-entry-check.test.data-package */
const leavesValuesOfDataPackages = Effect.gen(function* leavesValuesOfDataPackages() {
  const findings = yield* findingsFor('export { LIMIT, type Shape } from "#inner";\n');

  expect(findings).toStrictEqual(["Shape is a type that callers can derive"]);
});

/** @hime5 msch.public-entry-check.test.foreign */
const FOREIGN = 'export { area, LIMIT } from "../../bundled/index.ts";\n';

/** @hime5 msch.public-entry-check.test.bundled */
const judgesBundledPackagesAsOwn = Effect.gen(function* judgesBundledPackagesAsOwn() {
  const unbundled = yield* findingsFor(FOREIGN);
  const bundled = yield* findingsFor(FOREIGN, ["bundled"]);

  expect(unbundled).toStrictEqual([
    "area belongs to another package",
    "LIMIT belongs to another package",
  ]);
  expect(bundled).toStrictEqual(["LIMIT is not a function, an Effect or a Layer"]);
});

layer(fixtureLayer)("publicEntryCheckIn", (it) => {
  it.effect(
    "allows functions, Effects, Layers, the default export and types no call carries",
    () => allowsFunctionsAndTypesThatNoCallCarries,
  );

  it.effect(
    "judges what a private package bundled into this one declares as its own",
    () => judgesBundledPackagesAsOwn,
  );

  it.effect("refuses other types, constants and classes", () => refusesOtherTypesAndValues);

  it.effect(
    "leaves the values of a package that exports nothing that runs",
    () => leavesValuesOfDataPackages,
  );
});
