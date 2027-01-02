import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { Type } from "tsrs/sync";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { typedRuleOf } from "#/define-lint-rules/typed-rule.ts";
import type { ParserServices, TypedContext } from "#/define-lint-rules/typed-rule.ts";

import { isDictionary } from "./dictionary-use.ts";
import { erasedArguments, takesErasedArgument } from "./erased-argument.ts";
import { erasedForm } from "./type-erasure.ts";
import type { Reference } from "./variable-references.ts";
import { isDemanded, isErasing, isWidened, typeAt, writtenType } from "./widened-value.ts";
import type { AnnotatedFunction } from "./widened-value.ts";

/** @hime5 msch.no-type-erasure.widened-message */
const WIDENED =
  "This is a `{{known}}`, and the annotation `{{written}}` throws that away, so every reader has to guess or decode what was already known. Write the type it has, derive it from its Schema or function, or leave the annotation out. When nobody reads the value of an Effect, drop it with Effect.asVoid and write Effect.Effect<void, ...>.";

/** @hime5 msch.no-type-erasure.argument-message */
const ARGUMENT =
  "This passes a `{{known}}` to a parameter of type `{{written}}`, whose function then reads fields by name without knowing them. Give the parameter the type its callers have, or `unknown` when it decodes the value with a Schema.";

/** @hime5 msch.no-type-erasure.alias-message */
const ALIAS =
  "`{{written}}` names a type and is `unknown`, so it promises a shape that nobody checks. Define it as the type of the Schema that decodes the value, or write `unknown`.";

/** @hime5 msch.no-type-erasure.widened-message-id */
const WIDENED_ID = "widened";

/** @hime5 msch.no-type-erasure.argument-message-id */
const ARGUMENT_ID = "argument";

/** @hime5 msch.no-type-erasure.alias-message-id */
const ALIAS_ID = "alias";

const oncePerText = <Item extends ESTree.Node>(
  context: TypedContext,
  holds: (node: Item) => boolean,
): ((node: Item) => boolean) => {
  const found = new Map<string, boolean>();
  return (node) => found.getOrInsertComputed(context.sourceCode.getText(node), () => holds(node));
};

const describe = (services: ParserServices, types: readonly Type[]): string =>
  pipe(
    types,
    Arr.map((type) => services.program.native.checker.typeToString(type)),
    Arr.dedupe,
    Arr.join(" | "),
  );

const valueCheckOf =
  (context: TypedContext, services: ParserServices) =>
  (annotation: ESTree.TSType, values: readonly ESTree.Node[]): void => {
    const known = pipe(
      values,
      Arr.map((value) => typeAt(services, value)),
    );
    if (
      pipe(
        writtenType(services, annotation),
        Option.exists((written) => isWidened(services, written, known)),
      )
    ) {
      context.report({
        node: annotation,
        messageId: WIDENED_ID,
        data: {
          known: describe(services, known),
          written: context.sourceCode.getText(annotation),
        },
      });
    }
  };

const returnsVisitor = (context: TypedContext, services: ParserServices): Visitor => {
  const checkValues = valueCheckOf(context, services);
  const returned: ESTree.Node[][] = [];
  const enter = (): void => {
    returned.push([]);
  };
  const leave = (node: AnnotatedFunction): void => {
    const values = returned.pop() ?? [];
    if (node.type === "ArrowFunctionExpression" && node.body.type !== "BlockStatement") {
      values.push(node.body);
    }
    const { returnType } = node;
    if (
      Predicate.isNotNullish(returnType) &&
      !node.generator &&
      !node.async &&
      isErasing(services, returnType.typeAnnotation) &&
      !isDemanded(services, node)
    ) {
      checkValues(returnType.typeAnnotation, values);
    }
  };
  return {
    ArrowFunctionExpression: enter,
    "ArrowFunctionExpression:exit": leave,
    FunctionDeclaration: enter,
    "FunctionDeclaration:exit": leave,
    FunctionExpression: enter,
    "FunctionExpression:exit": leave,
    ReturnStatement: ({ argument }): void => {
      if (argument !== null) {
        pipe(
          Arr.last(returned),
          Option.map((values) => values.push(argument)),
        );
      }
    },
  };
};

const writtenValue = ({ identifier }: Reference): ESTree.Node => {
  const { parent } = identifier;
  if (parent.type === "AssignmentExpression" && parent.left === identifier) {
    return parent.right;
  }
  return identifier;
};

const valuesOf = (
  { sourceCode }: TypedContext,
  node: ESTree.VariableDeclarator,
): readonly ESTree.Node[] => [
  ...Option.toArray(Option.fromNullishOr(node.init)),
  ...pipe(
    sourceCode.getDeclaredVariables(node),
    Arr.flatMap(({ references }) => references),
    Arr.filter((reference) => reference.isWrite() && !reference.init),
    Arr.map(writtenValue),
  ),
];

const localsVisitor = (context: TypedContext, services: ParserServices): Visitor => {
  const checkValues = valueCheckOf(context, services);
  return {
    VariableDeclarator: (node): void => {
      const { typeAnnotation } = node.id;
      if (
        Predicate.isNotNullish(typeAnnotation) &&
        node.init !== null &&
        isErasing(services, typeAnnotation.typeAnnotation) &&
        !isDictionary(context, node)
      ) {
        checkValues(typeAnnotation.typeAnnotation, valuesOf(context, node));
      }
    },
  };
};

const argumentsVisitor = (context: TypedContext, services: ParserServices): Visitor => {
  const takesErased = oncePerText(context, (callee: ESTree.Node) =>
    takesErasedArgument(services.program.native, typeAt(services, callee)),
  );
  return {
    CallExpression: (node): void => {
      if (node.callee.type !== "Identifier" || !takesErased(node.callee)) {
        return;
      }
      for (const { argument, known, written } of erasedArguments(services, node)) {
        context.report({
          node: argument,
          messageId: ARGUMENT_ID,
          data: { known: describe(services, [known]), written: describe(services, [written]) },
        });
      }
    },
  };
};

const aliasesVisitor = (context: TypedContext, services: ParserServices): Visitor => {
  const isUnknownAlias = oncePerText(context, (annotation: ESTree.TSTypeReference) =>
    pipe(
      writtenType(services, annotation),
      Option.flatMap(erasedForm(services.program.native)),
      Option.contains("unknown"),
    ),
  );
  return {
    TSTypeReference: (node): void => {
      if (node.parent.type === "TSTypeAnnotation" && isUnknownAlias(node)) {
        context.report({
          node,
          messageId: ALIAS_ID,
          data: { written: context.sourceCode.getText(node) },
        });
      }
    },
  };
};

const visitorOf = (context: TypedContext, services: ParserServices): Visitor => ({
  ...returnsVisitor(context, services),
  ...localsVisitor(context, services),
  ...argumentsVisitor(context, services),
  ...aliasesVisitor(context, services),
});

/** @hime5 msch.no-type-erasure.rule */
export const noTypeErasure: Rule = typedRuleOf({
  meta: {
    type: "problem",
    messages: { [WIDENED_ID]: WIDENED, [ARGUMENT_ID]: ARGUMENT, [ALIAS_ID]: ALIAS },
  },
  visitorOf,
});
