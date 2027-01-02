import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Schema, pipe } from "effect";

import { problemIn } from "./config-file.ts";
import type { ConfigFile } from "./config-file.ts";

type Problem = Parameters<typeof describeFinding>[0];

/** @hime5 msch.config-export.start */
const START = 0;

/** @hime5 msch.config-export.builder */
const BUILDER = "defineConfig";

/** @hime5 msch.config-export.program */
const Program = Schema.Struct({ body: Schema.Array(Schema.Unknown) });

/** @hime5 msch.config-export.identifier */
const Identifier = Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String });

/** @hime5 msch.config-export.import */
const MschImport = Schema.Struct({
  type: Schema.Literal("ImportDeclaration"),
  source: Schema.Struct({ value: Schema.Literal(SELF_NAME) }),
  specifiers: Schema.Array(Schema.Unknown),
});

/** @hime5 msch.config-export.specifier */
const BuilderSpecifier = Schema.Struct({
  imported: Schema.Struct({ name: Schema.Literal(BUILDER) }),
  local: Identifier,
});

/** @hime5 msch.config-export.export */
const BuilderExport = Schema.Struct({
  type: Schema.Literal("ExportDefaultDeclaration"),
  declaration: Schema.Struct({ type: Schema.Literal("CallExpression"), callee: Identifier }),
});

const decodeProgram = Schema.decodeUnknownOption(Program);
const decodeImport = Schema.decodeUnknownOption(MschImport);
const decodeSpecifier = Schema.decodeUnknownOption(BuilderSpecifier);
const decodeExport = Schema.decodeUnknownOption(BuilderExport);

const statementsOf = (program: unknown): readonly unknown[] =>
  pipe(
    decodeProgram(program),
    Option.toArray,
    Arr.flatMap(({ body }) => body),
  );

const exportsMsch = (program: unknown): boolean => {
  const statements = statementsOf(program);
  const builders = pipe(
    statements,
    Arr.map((statement) => decodeImport(statement)),
    Arr.getSomes,
    Arr.flatMap(({ specifiers }) => specifiers),
    Arr.map((specifier) => decodeSpecifier(specifier)),
    Arr.getSomes,
    Arr.map(({ local }) => local.name),
  );
  return pipe(
    statements,
    Arr.map((statement) => decodeExport(statement)),
    Arr.getSomes,
    Arr.some(({ declaration }) => Arr.contains(builders, declaration.callee.name)),
  );
};

/** @internal */
export const configExportProblems = (config: ConfigFile): readonly Problem[] => {
  if (!config.isRoot || exportsMsch(config.program)) {
    return [];
  }
  return [
    problemIn("config-export")(config)(
      START,
      "The root vite.config.ts does not export what defineConfig of @r_masseater/msch returns, so nothing shows that the checks of msch are still in it. Write export default defineConfig({ … }) with defineConfig from @r_masseater/msch, and put every change inside its argument.",
    ),
  ];
};
