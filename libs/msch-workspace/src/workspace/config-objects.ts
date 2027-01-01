import { Array as Arr, Option, Schema, pipe } from "effect";

import {
  LocatedPropertyNode,
  ObjectExpressionNode,
  childrenOf,
  keyName,
  unwrapped,
} from "./config-literal.ts";

/** @hime5 msch.config-objects.config-builders */
const CONFIG_BUILDERS: readonly string[] = ["defineConfig", "mergeConfig"];

/** @hime5 msch.config-objects.identifier */
const Identifier = Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String });

const decodeIdentifier = Schema.decodeUnknownOption(Identifier);

const decodeObject = Schema.decodeUnknownOption(ObjectExpressionNode);

const decodeProperty = Schema.decodeUnknownOption(LocatedPropertyNode);

const decodeBuilderCall = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: Identifier,
    arguments: Schema.Array(Schema.Unknown),
  }),
);

const decodeFunction = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("ArrowFunctionExpression"), body: Schema.Unknown }),
);

const decodeReturn = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("ReturnStatement"), argument: Schema.Unknown }),
);

const decodeBlock = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("BlockStatement"), body: Schema.Array(Schema.Unknown) }),
);

const decodeDefaultExport = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ExportDefaultDeclaration"),
    declaration: Schema.Unknown,
  }),
);

const decodeDeclarator = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("VariableDeclarator"),
    id: Identifier,
    init: Schema.Unknown,
  }),
);

/** @hime5 msch.config-objects.program */
const Program = Schema.Struct({ body: Schema.Array(Schema.Unknown) });

const statementsOf = (program: unknown): readonly unknown[] =>
  pipe(
    Schema.decodeUnknownOption(Program)(program),
    Option.map(({ body }) => body),
    Option.getOrElse((): readonly unknown[] => []),
  );

const constantsOf = (statements: readonly unknown[]): ReadonlyMap<string, unknown> =>
  new Map(
    pipe(
      statements,
      Arr.flatMap(childrenOf),
      Arr.flatMap(childrenOf),
      Arr.flatMap((node) => Option.toArray(decodeDeclarator(node))),
      Arr.map(({ id, init }) => [id.name, init] as const),
    ),
  );

/** @hime5 msch.config-objects.config-setting */
export interface ConfigSetting {
  readonly name: string;
  readonly value: unknown;
  readonly start: number;
}

/** @hime5 msch.config-objects.config-object */
export interface ConfigObject {
  readonly settings: readonly ConfigSetting[];
  readonly isWhole: boolean;
}

const objectOf = ({ properties }: typeof ObjectExpressionNode.Type): ConfigObject => {
  const settings = pipe(
    properties,
    Arr.flatMap((property) => Option.toArray(decodeProperty(property))),
    Arr.map(({ key, value, start }): ConfigSetting => ({ name: keyName(key), value, start })),
  );
  return { settings, isWhole: settings.length === properties.length };
};

/** @internal */
export const settingsIn = (node: unknown): readonly ConfigSetting[] =>
  pipe(
    decodeObject(unwrapped(node)),
    Option.map(objectOf),
    Option.toArray,
    Arr.flatMap(({ settings }) => settings),
  );

const returnedBy = (body: unknown): readonly unknown[] =>
  Option.match(decodeBlock(body), {
    onNone: () => [body],
    onSome: (block) =>
      pipe(
        block.body,
        Arr.flatMap((statement) => Option.toArray(decodeReturn(statement))),
        Arr.map(({ argument }) => argument),
      ),
  });

const objectsFrom =
  (constants: ReadonlyMap<string, unknown>) =>
  (node: unknown): readonly ConfigObject[] => {
    const held = unwrapped(node);
    const next = [
      ...pipe(
        Option.toArray(decodeBuilderCall(held)),
        Arr.filter(({ callee }) => Arr.contains(CONFIG_BUILDERS, callee.name)),
        Arr.flatMap((call) => call.arguments),
      ),
      ...pipe(
        Option.toArray(decodeFunction(held)),
        Arr.flatMap(({ body }) => returnedBy(body)),
      ),
      ...pipe(
        Option.toArray(decodeIdentifier(held)),
        Arr.flatMap(({ name }) => Arr.fromNullishOr(constants.get(name))),
      ),
    ];
    return [
      ...pipe(Option.toArray(decodeObject(held)), Arr.map(objectOf)),
      ...pipe(next, Arr.flatMap(objectsFrom(constants))),
    ];
  };

/** @internal */
export const configObjectsIn = (program: unknown): readonly ConfigObject[] => {
  const statements = statementsOf(program);
  const objectsIn = objectsFrom(constantsOf(statements));
  return pipe(
    statements,
    Arr.flatMap((statement) => Option.toArray(decodeDefaultExport(statement))),
    Arr.map(({ declaration }) => declaration),
    Arr.flatMap(objectsIn),
  );
};
