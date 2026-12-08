import type { ParserServices, TypedContext } from "@r_masseater/oxlint-typed-rules";
import { Array as Arr, Match, Option, String as Str, pipe } from "effect";
import type { Node } from "tsrs/ast";
import { isTypeNode } from "tsrs/ast/is";
import type { Type } from "tsrs/sync";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { typedRuleOf } from "./typed-rule.ts";
import { ELEMENT, writablePartOf } from "./writable-part.ts";
import type { Mutability, WritablePart } from "./writable-part.ts";

/**
 * Report text telling the author that a parameter lets the function mutate its arguments, with the
 * writable part filled in.
 * @hime5 msch.readonly-parameters.message
 */
const MESSAGE =
  "A function must not be able to change its arguments, but {{part}}. Declare the parameter with a read-only type. Types declared by a package or by the language are exempt unless the language has a read-only form of them.";

/**
 * Key that ties each report of the rule to its message text.
 * @hime5 msch.readonly-parameters.message-id
 */
const MESSAGE_ID = "shouldBeReadonly";

/**
 * Phrase used in the report when the parameter's own type, not a nested part of it, is mutable.
 * @hime5 msch.readonly-parameters.whole-subject
 */
const WHOLE = "the type";

/**
 * Character joining the property names on the path to a writable part in the report.
 * @hime5 msch.readonly-parameters.path-separator
 */
const SEPARATOR = ".";

/**
 * Intrinsic primitive kinds that may carry a brand, so a branded string, number or bigint parameter
 * is not reported as mutable.
 * @hime5 msch.readonly-parameters.taggable-primitives
 */
const TAGGABLE: readonly string[] = ["string", "number", "bigint"];

/**
 * Parameter node that can carry a type annotation once a constructor parameter property is
 * unwrapped.
 */
type Annotated = ESTree.FormalParameter | ESTree.FormalParameterRest;

/** Every function or signature node whose parameters the rule inspects. */
type FunctionLike =
  | ESTree.ArrowFunctionExpression
  | ESTree.Function
  | ESTree.TSCallSignatureDeclaration
  | ESTree.TSConstructSignatureDeclaration
  | ESTree.TSFunctionType
  | ESTree.TSMethodSignature;

/**
 * Tells whether a type is a plain object with no call or construct signatures, the shape a brand
 * marker takes.
 */
const isBrandObject = (type: Type): boolean =>
  type.isObjectType() &&
  Arr.isReadonlyArrayEmpty(type.getCallSignatures()) &&
  Arr.isReadonlyArrayEmpty(type.getConstructSignatures());

/**
 * Tells whether a type is a literal, template literal or primitive that a brand can be attached to.
 */
const isTaggable = (type: Type): boolean =>
  type.isLiteralType() ||
  type.isTemplateLiteralType() ||
  (type.isIntrinsicType() && Arr.contains(TAGGABLE, type.intrinsicName));

/**
 * Tells whether an intersection consists only of primitives and brand objects, which cannot be
 * mutated and so are exempt.
 */
const isBrandedLiteral = (type: Type): boolean => {
  if (!type.isIntersectionType()) {
    return false;
  }
  const parts = type.getTypes();
  const objects = pipe(parts, Arr.filter(isBrandObject));
  const primitives = pipe(parts, Arr.filter(isTaggable));
  return (
    Arr.isReadonlyArrayNonEmpty(objects) &&
    Arr.isReadonlyArrayNonEmpty(primitives) &&
    objects.length + primitives.length === parts.length
  );
};

/** Accepts a branded primitive or a union made only of branded primitives. */
const isBrandedLiteralLike = (type: Type): boolean => {
  if (type.isUnionType()) {
    return pipe(type.getTypes(), Arr.every(isBrandedLiteral));
  }
  return isBrandedLiteral(type);
};

/**
 * Climbs to the widest ancestor node spanning exactly the same source range, so the checker
 * resolves the complete type annotation.
 */
const outermost = (node: Node): Node =>
  pipe(
    Option.fromNullishOr(node.parent),
    Option.filter((parent) => parent.getStart() === node.getStart() && parent.end === node.end),
    Option.match({ onNone: () => node, onSome: outermost }),
  );

/**
 * Takes the inner parameter out of a constructor parameter property so its annotation can be read.
 */
const unwrapped = (parameter: ESTree.ParamPattern): Annotated => {
  if (parameter.type === "TSParameterProperty") {
    return parameter.parameter;
  }
  return parameter;
};

/** Finds the declared type annotation of a parameter, looking through a default value. */
const annotationOf = (parameter: Annotated): Option.Option<ESTree.TSTypeAnnotation> => {
  if (parameter.type === "AssignmentPattern") {
    return Option.fromNullishOr(parameter.left.typeAnnotation);
  }
  return Option.fromNullishOr(parameter.typeAnnotation);
};

/** Resolves the declared annotation of a parameter to a checker type, if it has one. */
const annotatedType = (services: ParserServices, parameter: Annotated): Option.Option<Type> =>
  pipe(
    annotationOf(parameter),
    Option.map((annotation) =>
      outermost(services.esTreeNodeToTSNodeMap.get(annotation.typeAnnotation)),
    ),
    Option.filter(isTypeNode),
    Option.map((node) => services.program.native.checker.getTypeFromTypeNode(node)),
  );

/**
 * Renders the path to the writable part as the subject of the report sentence, or a phrase for the
 * whole type.
 */
const subjectOf = (path: readonly string[]): string => {
  if (Arr.isReadonlyArrayEmpty(path)) {
    return WHOLE;
  }
  return `\`${pipe(Arr.join(path, SEPARATOR), Str.replaceAll(`${SEPARATOR}${ELEMENT}`, ELEMENT))}\``;
};

/**
 * Words the report says about each kind of mutability, such as a mutable array or a writable index
 * signature.
 */
const predicateOf = Match.type<Mutability>().pipe(
  Match.discriminatorsExhaustive("kind")({
    array: () => "is a mutable array",
    tuple: () => "is a mutable tuple",
    property: () => "is writable",
    index: () => "has a writable index signature",
    form: ({ name, readonlyName }) =>
      `is a \`${name}\`, which has the read-only form \`${readonlyName}\``,
  }),
);

/** Builds the sentence fragment naming which part of a parameter is writable and how. */
const describe = ({ path, mutability }: WritablePart): string =>
  `${subjectOf(path)} ${predicateOf(mutability)}`;

/**
 * Checks the parameters of every function and signature node and reports each one whose declared
 * type lets the function mutate its argument.
 */
const visitorOf = (context: TypedContext, services: ParserServices): Visitor => {
  const partOf = writablePartOf(services.program.native);
  const check = ({ params }: FunctionLike): void => {
    for (const parameter of pipe(params, Arr.map(unwrapped))) {
      const part = pipe(
        annotatedType(services, parameter),
        Option.filter((type) => !isBrandedLiteralLike(type)),
        Option.flatMap(partOf),
      );
      if (Option.isSome(part)) {
        context.report({
          node: parameter,
          messageId: MESSAGE_ID,
          data: { part: describe(part.value) },
        });
      }
    }
  };
  return {
    ArrowFunctionExpression: check,
    FunctionDeclaration: check,
    FunctionExpression: check,
    TSCallSignatureDeclaration: check,
    TSConstructSignatureDeclaration: check,
    TSDeclareFunction: check,
    TSEmptyBodyFunctionExpression: check,
    TSFunctionType: check,
    TSMethodSignature: check,
  };
};

/**
 * Typed lint rule requiring function parameters to have read-only types so a function cannot change
 * what callers pass in.
 * @hime5 msch.readonly-parameters.rule
 */
export const readonlyParameters: Rule = typedRuleOf({
  meta: { type: "suggestion", messages: { [MESSAGE_ID]: MESSAGE } },
  visitorOf,
});
