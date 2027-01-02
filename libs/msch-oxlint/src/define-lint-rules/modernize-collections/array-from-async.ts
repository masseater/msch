import { Array as Arr, Option, Schema, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import { fixableWith } from "#/define-lint-rules/autofix.ts";

import { collectingAtOnce } from "./array-repair.ts";
import { expressionOf, onlyStatement } from "./get-or-insert-ast.ts";

/** @hime5 msch.array-from-async.message */
const MESSAGE =
  "Collect an async iterable with Array.fromAsync, passing the mapping as its second argument. Do not push each item from a for await loop.";

/** @hime5 msch.array-from-async.alone */
const ALONE = 1;

/** @hime5 msch.array-from-async.declaration-schema */
const DeclarationSchema = Schema.Struct({
  type: Schema.Literal("VariableDeclaration"),
  declarations: Schema.Array(Schema.Unknown),
});

const decodeLoop = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ForOfStatement"),
    await: Schema.Literal(true),
    left: DeclarationSchema,
    body: Schema.Unknown,
  }),
);

/** @hime5 msch.array-from-async.push-name-schema */
const PushNameSchema = Schema.Struct({
  type: Schema.Literal("Identifier"),
  name: Schema.Literal("push"),
});

/** @hime5 msch.array-from-async.push-callee-schema */
const PushCalleeSchema = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  computed: Schema.Literal(false),
  property: PushNameSchema,
});

/** @hime5 msch.array-from-async.argument-schema */
const ArgumentSchema = Schema.Struct({ type: Schema.String });

const decodePush = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: PushCalleeSchema,
    arguments: Schema.Array(ArgumentSchema),
  }),
);

const pushesOne = (statement: unknown): boolean =>
  pipe(
    expressionOf(statement),
    Option.flatMap(decodePush),
    Option.exists(
      (call) =>
        call.arguments.length === ALONE &&
        !pipe(
          call.arguments,
          Arr.some((argument) => argument.type === "SpreadElement"),
        ),
    ),
  );

const collectsByHand = (node: unknown): boolean =>
  pipe(
    decodeLoop(node),
    Option.filter((loop) => loop.left.declarations.length === ALONE),
    Option.flatMap((loop) => onlyStatement(loop.body)),
    Option.exists(pushesOne),
  );

/** @hime5 msch.array-from-async.rule */
export const arrayFromAsync: Rule = {
  meta: { type: "suggestion", fixable: "code" },
  create: (context) => ({
    ForOfStatement: (node): void => {
      if (collectsByHand(node)) {
        context.report(fixableWith({ node, message: MESSAGE }, collectingAtOnce(context, node)));
      }
    },
  }),
};
