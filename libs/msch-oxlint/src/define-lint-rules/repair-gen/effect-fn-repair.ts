import { Array as Arr, Option, Order, Predicate, String as Str, pipe } from "effect";
import type { Context, ESTree } from "vite-plus/lint/plugins";

import { nodeOf, onlyOne } from "#/define-lint-rules/autofix.ts";
import type { Repair } from "#/define-lint-rules/autofix.ts";
import { nodesIn } from "#/define-lint-rules/body-nodes.ts";
import { memberOf } from "#/define-lint-rules/recovery-call.ts";

import type { ReturnedGen } from "./returned-gen.ts";

type Token = ReturnType<Context["sourceCode"]["getTokens"]>[number];

/** @hime5 msch.effect-fn-repair.span */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** @hime5 msch.effect-fn-repair.brace-width */
const BRACE = 1;

/** @hime5 msch.effect-fn-repair.sole-definition */
const SOLE = 1;

/** @hime5 msch.effect-fn-repair.lexical-this */
const LEXICAL: readonly string[] = ["this", "super", "arguments"];

/** @hime5 msch.effect-fn-repair.steps-of-one-argument */
const ONE_ARGUMENT: readonly string[] = [
  "asSome",
  "asVoid",
  "exit",
  "flatten",
  "flip",
  "option",
  "orDie",
  "result",
  "sandbox",
  "scoped",
];

/** @hime5 msch.effect-fn-repair.reserved-words */
const RESERVED: readonly string[] = [
  "await",
  "catch",
  "class",
  "debugger",
  "default",
  "delete",
  "do",
  "export",
  "extends",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "new",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
];

const isNameUse = (names: readonly string[], tokens: readonly Token[]): boolean =>
  pipe(
    tokens,
    Arr.some(
      ({ value }, index) =>
        Arr.contains(names, value) &&
        !pipe(
          Arr.get(tokens, index - BRACE),
          Option.exists((previous) => previous.value === "." || previous.value === "?."),
        ) &&
        !pipe(
          Arr.get(tokens, index + BRACE),
          Option.exists((next) => next.value === ":"),
        ),
    ),
  );

const innerOf = ({ start, end }: Span): Span => ({ start: start + BRACE, end: end - BRACE });

const declaredBy = (context: Context, nodes: readonly ESTree.Node[]): readonly string[] =>
  pipe(
    nodes,
    Arr.flatMap((node) => context.sourceCode.getDeclaredVariables(node)),
    Arr.map(({ name }) => name),
  );

const isSpanStep = (step: ESTree.Node): boolean =>
  pipe(
    nodeOf("CallExpression")(step),
    Option.exists(
      ({ callee, arguments: given }) =>
        Option.contains(memberOf(["Effect"])(callee), "withSpan") && given.length === SOLE,
    ),
  );

const hasLostSpan = (step: ESTree.Node): boolean =>
  pipe(
    nodeOf("CallExpression")(step),
    Option.exists(({ callee }) => Option.contains(memberOf(["Effect"])(callee), "withSpan")),
  ) && !isSpanStep(step);

const isNestedFunction = ({ type }: ESTree.Node): boolean =>
  type === "ArrowFunctionExpression" ||
  type === "FunctionExpression" ||
  type === "FunctionDeclaration";

const stepText = (context: Context, step: ESTree.Node): string => {
  const text = context.sourceCode.getText(step);
  const isReady =
    step.type === "CallExpression" ||
    isNestedFunction(step) ||
    pipe(
      memberOf(["Effect"])(step),
      Option.exists((name) => Arr.contains(ONE_ARGUMENT, name)),
    );
  if (isReady) {
    return text;
  }
  return `(effect) => ${text}(effect)`;
};

const isNamedElsewhere = (context: Context, annotation: ESTree.Node): boolean => {
  const { sourceCode } = context;
  const inside = sourceCode.getTokens(annotation);
  const outside = pipe(
    sourceCode.getTokens(sourceCode.ast),
    Arr.filter(({ start, end }) => start < annotation.start || end > annotation.end),
    Arr.map(({ value }) => value),
  );
  const imported = pipe(
    sourceCode.ast.body,
    Arr.filter((statement) => statement.type === "ImportDeclaration"),
    Arr.flatMap(({ specifiers }) => specifiers),
    Arr.map(({ local }) => local.name),
  );
  return pipe(
    inside,
    Arr.map(({ value }) => value),
    Arr.intersection(imported),
    Arr.every(
      (name) =>
        pipe(
          outside,
          Arr.filter((value) => value === name),
        ).length > SOLE,
    ),
  );
};

const annotationText = (
  context: Context,
  { node }: ReturnedGen,
  isKept: boolean,
): Option.Option<string> => {
  if (Predicate.isNullish(node.returnType)) {
    return Option.some("");
  }
  const written = node.returnType.typeAnnotation;
  if (!isKept) {
    return pipe(
      Option.some(""),
      Option.filter(() => isNamedElsewhere(context, written)),
    );
  }
  if (
    written.type !== "TSTypeReference" ||
    context.sourceCode.getText(written.typeName) !== "Effect.Effect"
  ) {
    return Option.none();
  }
  const given = pipe(
    Option.fromNullishOr(written.typeArguments),
    Option.match({ onNone: () => "", onSome: (found) => context.sourceCode.getText(found) }),
  );
  return Option.some(`: Effect.fn.Return${given}`);
};

const leadingStatements = ({ node, statement }: ReturnedGen): readonly ESTree.Node[] =>
  pipe(
    statement,
    Option.flatMap(() => Option.fromNullishOr(node.body)),
    Option.flatMap(nodeOf("BlockStatement")),
    Option.map(({ body }): readonly ESTree.Node[] => pipe(body, Arr.dropRight(SOLE))),
    Option.getOrElse((): readonly ESTree.Node[] => []),
  );

const leadingText = (context: Context, found: ReturnedGen): string => {
  const { text } = context.sourceCode;
  const statements = leadingStatements(found);
  const isBounded = Option.all({
    body: Option.fromNullishOr(found.node.body),
    statement: found.statement,
  });
  if (Option.isNone(isBounded)) {
    return "";
  }
  const { body, statement } = isBounded.value;
  const inserted = pipe(
    statements,
    Arr.flatMap(nodesIn(isNestedFunction)),
    Arr.map(nodeOf("ReturnStatement")),
    Arr.getSomes,
    Arr.map(({ argument }) => Option.fromNullishOr(argument)),
    Arr.getSomes,
    Arr.map(({ start }) => start),
    Arr.sortBy(Order.Number),
  );
  const bounds = [body.start + BRACE, ...inserted, statement.start];
  const ends = pipe(bounds, Arr.drop(SOLE));
  return pipe(
    Arr.zip(bounds, ends),
    Arr.map(([from, until]) => Str.slice(from, until)(text)),
    Arr.join("yield* "),
  );
};

const paramsText = (context: Context, { node }: ReturnedGen): string =>
  pipe(
    Option.all({ first: Arr.head(node.params), last: Arr.last(node.params) }),
    Option.match({
      onNone: () => "",
      onSome: ({ first, last }) => Str.slice(first.start, last.end)(context.sourceCode.text),
    }),
  );

const isCalledBefore = (context: Context, { node }: ReturnedGen): boolean =>
  node.type === "FunctionDeclaration" &&
  pipe(
    context.sourceCode.getDeclaredVariables(node),
    Arr.take(SOLE),
    Arr.some(
      ({ defs, references, scope }) =>
        defs.length > SOLE ||
        pipe(
          references,
          Arr.some(
            ({ from, identifier }) =>
              identifier.start < node.start && from.variableScope === scope.variableScope,
          ),
        ),
    ),
  );

const isOverloaded = ({ node }: ReturnedGen): boolean => {
  const { parent } = node;
  if (parent.type !== "VariableDeclarator") {
    return (
      parent.type === "MethodDefinition" ||
      (parent.type === "Property" && (parent.method || parent.kind !== "init"))
    );
  }
  return pipe(
    Option.fromNullishOr(parent.id.typeAnnotation),
    Option.exists(({ typeAnnotation }) => typeAnnotation.type === "TSTypeLiteral"),
  );
};

const usesIn =
  (context: Context) =>
  (names: readonly string[], parts: readonly ESTree.Node[]): boolean =>
    pipe(
      parts,
      Arr.some((part) => isNameUse(names, context.sourceCode.getTokens(part))),
    );

/** @hime5 msch.effect-fn-repair.move */
interface Move {
  readonly found: ReturnedGen;
  readonly generator: ESTree.Function;
  readonly name: string;
}

const isInnerFunction = ({ node: { parent } }: ReturnedGen): boolean =>
  isNestedFunction(parent) || parent.type === "ReturnStatement";

const spanName = (
  context: Context,
  found: ReturnedGen,
  generator: ESTree.Function,
): Option.Option<string> => {
  const { name, node } = found;
  const parts = [
    ...node.params,
    ...leadingStatements(found),
    ...Option.toArray(Option.fromNullishOr<ESTree.Node | null>(generator.body)),
  ];
  const isUsed = usesIn(context);
  const given = pipe(
    Option.some(name),
    Option.filter((wanted) => !Arr.contains(RESERVED, wanted) && !isUsed([wanted], parts)),
  );
  const own = pipe(
    Option.fromNullishOr(generator.id),
    Option.map((id) => id.name),
    Option.filter((written) => written !== name && !isUsed([written], parts)),
  );
  if (isInnerFunction(found)) {
    return Option.orElse(own, () => given);
  }
  return Option.orElse(given, () => own);
};

const isMovable = (context: Context, { found, generator, name }: Move): boolean => {
  const { node, steps } = found;
  const leading = leadingStatements(found);
  const own = pipe(
    declaredBy(context, [node, ...leading]),
    Arr.filter((declared) => declared !== found.name),
  );
  const inner = pipe(
    Option.fromNullishOr(generator.body),
    Option.map(({ body }) => declaredBy(context, body)),
    Option.getOrElse((): readonly string[] => []),
  );
  const isUsed = usesIn(context);
  return (
    !isCalledBefore(context, found) &&
    !isOverloaded(found) &&
    !pipe(steps, Arr.some(hasLostSpan)) &&
    !isUsed(own, steps) &&
    !isUsed(LEXICAL, [...node.params, ...leading, ...steps]) &&
    Arr.isReadonlyArrayEmpty(Arr.intersection(own, inner)) &&
    !Arr.contains(inner, name)
  );
};

const soleGenerator = ({ gen }: ReturnedGen): Option.Option<ESTree.Function> =>
  pipe(
    onlyOne(gen.arguments),
    Option.flatMap((argument) =>
      Option.liftPredicate(
        argument,
        (given): given is ESTree.Argument & ESTree.Function =>
          given.type === "FunctionExpression" &&
          given.generator &&
          Arr.isReadonlyArrayEmpty(given.params),
      ),
    ),
  );

const movedFrom = (context: Context, found: ReturnedGen): Option.Option<Move> =>
  pipe(
    soleGenerator(found),
    Option.flatMap((generator) =>
      pipe(
        spanName(context, found, generator),
        Option.map((name): Move => ({ found, generator, name })),
      ),
    ),
    Option.filter((move) => isMovable(context, move)),
  );

const typeParametersText = (context: Context, { node }: ReturnedGen): string =>
  pipe(
    Option.fromNullishOr(node.typeParameters),
    Option.match({ onNone: () => "", onSome: (given) => context.sourceCode.getText(given) }),
  );

const innerText = (context: Context, { generator }: Move): string =>
  pipe(
    Option.fromNullishOr(generator.body),
    Option.match({
      onNone: () => "",
      onSome: (body) => {
        const { start, end } = innerOf(body);
        return Str.slice(start, end)(context.sourceCode.text);
      },
    }),
  );

const effectFnText = (context: Context, move: Move): Option.Option<string> => {
  const { found, name } = move;
  const steps = pipe(
    found.steps,
    Arr.filter((step) => !isSpanStep(step)),
    Arr.map((step) => `, ${stepText(context, step)}`),
    Arr.join(""),
  );
  const head = `${name}${typeParametersText(context, found)}(${paramsText(context, found)})`;
  const body = `${leadingText(context, found)}${innerText(context, move)}`;
  return pipe(
    annotationText(context, found, Str.isEmpty(steps)),
    Option.map((annotation) => `Effect.fn(function* ${head}${annotation} {${body}}${steps})`),
  );
};

export const writingEffectFn = (context: Context, found: ReturnedGen): Option.Option<Repair> => {
  const { name, node } = found;
  return pipe(
    movedFrom(context, found),
    Option.filter(() => node.parent.type !== "ExportDefaultDeclaration"),
    Option.flatMap((move) => effectFnText(context, move)),
    Option.map((text): Repair => {
      if (node.type === "FunctionDeclaration") {
        return (fixer) => fixer.replaceText(node, `const ${name} = ${text};`);
      }
      return (fixer) => fixer.replaceText(node, text);
    }),
  );
};
