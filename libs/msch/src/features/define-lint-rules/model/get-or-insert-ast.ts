import { Array as Arr, Option, Predicate, Schema, String as Str, pipe } from "effect";

/** Visitor keys per AST node type, listing the properties that hold child nodes. */
export type Keys = Readonly<Record<string, readonly string[] | undefined>>;

/** Source text and visitor keys a rule needs to read node text and walk the tree. */
export interface Scope {
  readonly text: string;
  readonly keys: Keys;
}

/**
 * A map method call found in code: the receiver's text, the key's text and the value's text when
 * one is passed.
 */
export interface Access {
  readonly map: string;
  readonly key: string;
  readonly value: Option.Option<string>;
}

/**
 * Index of the start offset in an AST node's range pair.
 * @hime5 msch.get-or-insert-ast.range-start
 */
const START = 0;

/**
 * Index of the end offset in an AST node's range pair.
 * @hime5 msch.get-or-insert-ast.range-end
 */
const END = 1;

/**
 * Position of the key among a map method call's arguments.
 * @hime5 msch.get-or-insert-ast.key-argument
 */
const KEY = 0;

/**
 * Position of the value among a map method call's arguments.
 * @hime5 msch.get-or-insert-ast.value-argument
 */
const VALUE = 1;

/**
 * Statement count a block must have to be treated as its single statement.
 * @hime5 msch.get-or-insert-ast.single-statement-count
 */
const ONE = 1;

/** Shape of a node's start and end offsets in the source. */
const RangeSchema = Schema.Tuple([Schema.Finite, Schema.Finite]);

/** Shape of any AST node that carries source offsets. */
const RangedSchema = Schema.Struct({ range: RangeSchema });

/** An AST node known to carry source offsets. */
type Ranged = typeof RangedSchema.Type;

/** Reads a node as one that carries source offsets, if it does. */
const decodeRanged = Schema.decodeUnknownOption(RangedSchema);

/** Shape of a plain identifier node. */
const IdentifierSchema = Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String });

/** Shape of a non-computed property access such as map.get. */
const MemberSchema = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  computed: Schema.Literal(false),
  object: RangedSchema,
  property: IdentifierSchema,
});

/** Shape of a method call on an object, with its arguments. */
const MemberCallSchema = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: MemberSchema,
  arguments: Schema.Array(RangedSchema),
});

/** Reads a node as a method call on an object, if it is one. */
const decodeMemberCall = Schema.decodeUnknownOption(MemberCallSchema);

/** Reads a node as any call expression with its callee and arguments, if it is one. */
const decodeCall = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: RangedSchema,
    arguments: Schema.Array(Schema.Unknown),
  }),
);

/** Reads a node as a braced block with its statements, if it is one. */
const decodeBlock = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("BlockStatement"), body: Schema.Array(Schema.Unknown) }),
);

/** Reads a statement as a bare expression statement, if it is one. */
const decodeExpressionStatement = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("ExpressionStatement"), expression: Schema.Unknown }),
);

/** Reads a statement as a return with an argument, if it is one. */
const decodeReturn = Schema.decodeUnknownOption(
  Schema.Struct({ type: Schema.Literal("ReturnStatement"), argument: RangedSchema }),
);

/** Reads any value that carries a node type tag. */
const decodeTyped = Schema.decodeUnknownOption(Schema.Struct({ type: Schema.String }));

/** Cuts a node's source text out of the file by its offsets. */
const textOf =
  (scope: Scope) =>
  (node: Ranged): string =>
    Str.slice(node.range[START], node.range[END])(scope.text);

/** Gives the source text of an unknown node when it carries offsets. */
export const textOfNode =
  (scope: Scope) =>
  (node: unknown): Option.Option<string> =>
    pipe(decodeRanged(node), Option.map(textOf(scope)));

/** Recognizes a call of the given method on a map and reads its receiver, key and value text. */
export const accessOf =
  (scope: Scope) =>
  (method: string) =>
  (node: unknown): Option.Option<Access> =>
    pipe(
      decodeMemberCall(node),
      Option.filter((call) => call.callee.property.name === method),
      Option.flatMap((call) =>
        pipe(
          Arr.get(call.arguments, KEY),
          Option.map((key) => ({
            map: textOf(scope)(call.callee.object),
            key: textOf(scope)(key),
            value: pipe(Arr.get(call.arguments, VALUE), Option.map(textOf(scope))),
          })),
        ),
      ),
    );

/** Tells whether two map calls address the same receiver and key. */
export const sameEntry =
  (left: Access) =>
  (right: Access): boolean =>
    left.map === right.map && left.key === right.key;

/** Gives a call's arguments when its callee text matches a pattern. */
export const calleeMatches =
  (scope: Scope) =>
  (pattern: RegExp) =>
  (node: unknown): Option.Option<readonly unknown[]> =>
    pipe(
      decodeCall(node),
      Option.filter((call) => pattern.test(textOf(scope)(call.callee))),
      Option.map((call) => call.arguments),
    );

/** Unwraps the expression inside an expression statement. */
export const expressionOf = (statement: unknown): Option.Option<unknown> =>
  pipe(
    decodeExpressionStatement(statement),
    Option.map((found) => found.expression),
  );

/** Gives the source text a return statement returns. */
export const returnedText =
  (scope: Scope) =>
  (statement: unknown): Option.Option<string> =>
    pipe(
      decodeReturn(statement),
      Option.map((found) => textOf(scope)(found.argument)),
    );

/** Gives the statements of a braced block. */
export const bodyOf = (node: unknown): Option.Option<readonly unknown[]> =>
  pipe(
    decodeBlock(node),
    Option.map((block) => block.body),
  );

/** Gives the single statement of a block, or the statement itself when it is not a block. */
export const onlyStatement = (statement: unknown): Option.Option<unknown> =>
  Option.match(bodyOf(statement), {
    onNone: () => Option.some(statement),
    onSome: (body) =>
      Option.flatMap(
        Option.liftPredicate(body, (all) => all.length === ONE),
        Arr.head,
      ),
  });

/** Gives a node's type tag, or an empty string for a value that has none. */
export const typeOf = (node: unknown): string =>
  pipe(decodeTyped(node), Option.match({ onNone: () => "", onSome: (found) => found.type }));

/** Gives the enclosing node of a node, when the parser linked one. */
export const parentOf = (node: unknown): Option.Option<unknown> =>
  pipe(
    Option.liftPredicate(node, Predicate.hasProperty("parent")),
    Option.flatMap((found) => Option.fromNullishOr(found.parent)),
  );

/** Lists the child nodes of a node by following its visitor keys. */
const childrenOf = (keys: Keys, node: unknown): readonly unknown[] =>
  pipe(
    Option.liftPredicate(node, Predicate.isObject),
    Option.match({
      onNone: (): readonly unknown[] => [],
      onSome: (found) =>
        pipe(
          keys[typeOf(found)] ?? [],
          Arr.flatMap((key): readonly unknown[] =>
            pipe(
              Option.liftPredicate(found, Predicate.hasProperty(key)),
              Option.match({
                onNone: (): readonly unknown[] => [],
                onSome: (owner) => Arr.ensure(owner[key]),
              }),
            ),
          ),
          Arr.filter(Predicate.isObject),
        ),
    }),
  );

/** Lists a node and every node below it, depth first. */
export const descendants =
  (keys: Keys) =>
  (node: unknown): readonly unknown[] => [
    node,
    ...pipe(childrenOf(keys, node), Arr.flatMap(descendants(keys))),
  ];

/** Finds every call of the given map method anywhere under a node. */
export const accessesIn =
  (scope: Scope) =>
  (method: string) =>
  (node: unknown): readonly Access[] =>
    pipe(descendants(scope.keys)(node), Arr.map(accessOf(scope)(method)), Arr.getSomes);
