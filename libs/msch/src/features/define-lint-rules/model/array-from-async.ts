import { Array as Arr, Option, Schema, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import { expressionOf, onlyStatement } from "./get-or-insert-ast.ts";

/**
 * Tells the author to collect an async iterable with Array.fromAsync and its mapping argument
 * instead of pushing in a for await loop.
 * @hime5 msch.array-from-async.message
 */
const MESSAGE =
  "Collect an async iterable with Array.fromAsync, passing the mapping as its second argument. Do not push each item from a for await loop.";

/**
 * Count of exactly one, for the loop variable and the pushed argument.
 * @hime5 msch.array-from-async.one
 */
const ONE = 1;

/** Shape of the variable declaration that introduces the loop variable. */
const DeclarationSchema = Schema.Struct({
  type: Schema.Literal("VariableDeclaration"),
  declarations: Schema.Array(Schema.Unknown),
});

/** Decodes a for await loop over an async iterable. */
const decodeLoop = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ForOfStatement"),
    await: Schema.Literal(true),
    left: DeclarationSchema,
    body: Schema.Unknown,
  }),
);

/** Shape of the push method name. */
const PushNameSchema = Schema.Struct({
  type: Schema.Literal("Identifier"),
  name: Schema.Literal("push"),
});

/** Shape of a push method access on an array. */
const PushCalleeSchema = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  computed: Schema.Literal(false),
  property: PushNameSchema,
});

/** Shape of a call argument, kept to its node kind to spot spreads. */
const ArgumentSchema = Schema.Struct({ type: Schema.String });

/** Decodes a push call with its arguments. */
const decodePush = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: PushCalleeSchema,
    arguments: Schema.Array(ArgumentSchema),
  }),
);

/** Recognizes a statement that pushes a single non-spread value. */
const pushesOne = (statement: unknown): boolean =>
  pipe(
    expressionOf(statement),
    Option.flatMap(decodePush),
    Option.exists(
      (call) =>
        call.arguments.length === ONE &&
        !pipe(
          call.arguments,
          Arr.some((argument) => argument.type === "SpreadElement"),
        ),
    ),
  );

/** Recognizes a for await loop whose only statement pushes each item into an array. */
const collectsByHand = (node: unknown): boolean =>
  pipe(
    decodeLoop(node),
    Option.filter((loop) => loop.left.declarations.length === ONE),
    Option.flatMap((loop) => onlyStatement(loop.body)),
    Option.exists(pushesOne),
  );

/**
 * Lint rule that reports async iterables collected by hand with push instead of Array.fromAsync.
 * @hime5 msch.array-from-async.rule
 */
export const arrayFromAsync: Rule = {
  meta: { type: "suggestion" },
  create: (context) => ({
    ForOfStatement: (node): void => {
      if (collectsByHand(node)) {
        context.report({ node, message: MESSAGE });
      }
    },
  }),
};
