import { childrenOf, keyName, keySchema } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Option, Predicate, Record as Rec, Schema, pipe } from "effect";

/** @hime5 msch.shipped-config.unshipped-sections */
const UNSHIPPED_SECTIONS = new Set(["fmt", "lint", "msch", "presets", "staged", "test"]);

/** @hime5 msch.shipped-config.tasks-section */
const TASKS_SECTION = new Set(["run"]);

/** @hime5 msch.shipped-config.unshipped-task-keys */
const UNSHIPPED_TASK_KEYS = new Set(["cache", "test"]);

/** @hime5 msch.shipped-config.notation-keys */
const NOTATION_KEYS = new Set(["start", "end", "raw"]);

/** @hime5 msch.shipped-config.import-type */
const IMPORT = "ImportDeclaration";

/** @hime5 msch.shipped-config.name */
const Name = Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String });

/** @hime5 msch.shipped-config.imported-name */
const ImportedName = Schema.Struct({
  type: Schema.Literal(IMPORT),
  specifiers: Schema.Tuple([Schema.Struct({ local: Name })]),
});

/** @hime5 msch.shipped-config.constant */
const Constant = Schema.Struct({
  type: Schema.Literal("VariableDeclaration"),
  declarations: Schema.Tuple([Schema.Struct({ id: Name })]),
});

const decodeProgram = Schema.decodeUnknownOption(
  Schema.Struct({ body: Schema.Array(Schema.Unknown) }),
);

const decodeName = Schema.decodeUnknownOption(Name);

const decodeImportedName = Schema.decodeUnknownOption(ImportedName);

const decodeConstant = Schema.decodeUnknownOption(Constant);

const decodeImport = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal(IMPORT),
    source: Schema.Unknown,
    specifiers: Schema.NonEmptyArray(Schema.Unknown),
  }),
);

const decodeProperty = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("Property"),
    computed: Schema.Literal(false),
    key: keySchema(),
  }),
);

const isPart = Schema.is(Schema.Struct({ type: Schema.Literals(["Property", "SpreadElement"]) }));

const isConfig = Schema.is(Schema.Struct({ type: Schema.Literal("ExportDefaultDeclaration") }));

const isNamed =
  (names: ReadonlySet<string>) =>
  (node: unknown): boolean =>
    pipe(
      decodeProperty(node),
      Option.exists(({ key }) => names.has(keyName(key))),
    );

const without =
  (names: ReadonlySet<string>, change: (node: unknown) => unknown) =>
  (node: unknown): unknown => {
    if (Arr.isArray(node)) {
      return pipe(
        node,
        Arr.filter((child) => !isNamed(names)(child)),
        Arr.map(change),
      );
    }
    if (Predicate.isReadonlyObject(node)) {
      return pipe(node, Rec.map(change));
    }
    return node;
  };

const shippedTasks = (node: unknown): unknown => without(UNSHIPPED_TASK_KEYS, shippedTasks)(node);

const shippedSections = (node: unknown): unknown => {
  if (isNamed(TASKS_SECTION)(node)) {
    return shippedTasks(node);
  }
  if (isPart(node)) {
    return node;
  }
  return without(UNSHIPPED_SECTIONS, shippedSections)(node);
};

const partsOf = (statement: unknown): readonly unknown[] => {
  const imported = decodeImport(statement);
  if (Option.isSome(imported)) {
    const { type, source, specifiers } = imported.value;
    return pipe(
      specifiers,
      Arr.map((specifier) => ({ type, source, specifiers: [specifier] })),
    );
  }
  if (isConfig(statement)) {
    return [shippedSections(statement)];
  }
  return [statement];
};

const declaredName = (statement: unknown): Option.Option<string> =>
  pipe(
    decodeImportedName(statement),
    Option.map(({ specifiers: [{ local }] }) => local.name),
    Option.orElse(() =>
      pipe(
        decodeConstant(statement),
        Option.map(({ declarations: [{ id }] }) => id.name),
      ),
    ),
  );

const mentions =
  (name: string) =>
  (node: unknown): boolean =>
    pipe(
      decodeName(node),
      Option.exists((found) => found.name === name),
    ) || pipe(childrenOf(node), Arr.some(mentions(name)));

const isUsed =
  (statements: readonly unknown[]) =>
  (statement: unknown): boolean =>
    pipe(
      declaredName(statement),
      Option.match({
        onNone: () => true,
        onSome: (name) =>
          pipe(
            statements,
            Arr.some((other) => other !== statement && mentions(name)(other)),
          ),
      }),
    );

const used = (statements: readonly unknown[]): readonly unknown[] => {
  const kept = pipe(statements, Arr.filter(isUsed(statements)));
  if (kept.length === statements.length) {
    return kept;
  }
  return used(kept);
};

const withoutNotation = (node: unknown): unknown => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.map(withoutNotation));
  }
  if (Predicate.isReadonlyObject(node)) {
    return pipe(
      node,
      Rec.filter((_value, key) => !NOTATION_KEYS.has(key)),
      Rec.map(withoutNotation),
    );
  }
  return node;
};

/** @internal */
export const shippedConfig = (program: unknown): Option.Option<unknown> =>
  pipe(
    decodeProgram(program),
    Option.map(({ body }) => pipe(body, Arr.flatMap(partsOf), used, withoutNotation)),
  );
