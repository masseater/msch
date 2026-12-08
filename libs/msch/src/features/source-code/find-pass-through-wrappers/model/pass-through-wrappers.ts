import {
  SignatureKind,
  SyntaxKind,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isNewExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSpreadElement,
  isVariableDeclaration,
} from "@r_masseater/repo-kit/compiler";
import type {
  ArrowFunction,
  CallExpression,
  Checker,
  Expression,
  FunctionDeclaration,
  FunctionExpression,
  Identifier,
  Node,
  ParameterDeclaration,
  SourceFile,
} from "@r_masseater/repo-kit/compiler";
import { problemAt } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { descendantsOf, symbolAtLocation } from "@r_masseater/repo-kit/syntax";
import { Array as Arr, Option, Predicate, pipe } from "effect";

/** A function that may only forward its parameters. */
type Wrapper = FunctionDeclaration | ArrowFunction | FunctionExpression;

/** A call or construction that a function returns, with what may change how it is called. */
interface Forward {
  readonly node: Expression;
  readonly callee: Expression;
  readonly kind: SignatureKind;
  readonly arguments: readonly Expression[];
  readonly typed: boolean;
  readonly optional: boolean;
}

/** A named function that may be a pass-through wrapper. */
interface Candidate {
  readonly name: Identifier;
  readonly wrapper: Wrapper;
}

/**
 * Rule name under which a pass-through wrapper is reported.
 * @hime5 msch.pass-through-wrappers.rule
 */
const RULE: RuleName = "pass-through-wrapper";

/**
 * Number of statements a block body has when it only returns a call.
 * @hime5 msch.pass-through-wrappers.single-statement
 */
const SINGLE_STATEMENT = 1;

/**
 * Number of declarations a function has when it is not overloaded.
 * @hime5 msch.pass-through-wrappers.single-declaration
 */
const SINGLE_DECLARATION = 1;

/**
 * Name of the parameter that types this, which a caller does not pass.
 * @hime5 msch.pass-through-wrappers.this-parameter
 */
const THIS_PARAMETER = "this";

/**
 * Arguments of a construction written without parentheses.
 * @hime5 msch.pass-through-wrappers.no-arguments
 */
const NO_ARGUMENTS: readonly Expression[] = [];

/** Explains that a function only forwards to its callee and should be replaced by it. */
const messageOf = (callee: string): string =>
  `This function only passes its parameters to ${callee} unchanged. Call ${callee} directly and delete this function.`;

/** Strips the parentheses around an expression. */
const unwrapped = (expression: Expression): Expression => {
  if (isParenthesizedExpression(expression)) {
    return unwrapped(expression.expression);
  }
  return expression;
};

/** Tells whether an expression is an arrow function or a function expression. */
const isWrapperExpression = (
  expression: Expression,
): expression is ArrowFunction | FunctionExpression =>
  isArrowFunction(expression) || isFunctionExpression(expression);

/** Finds the name and function of a declaration that could be a wrapper. */
const candidateOf = (node: Node): Option.Option<Candidate> => {
  if (isFunctionDeclaration(node)) {
    return pipe(
      Option.fromUndefinedOr(node.name),
      Option.map((name) => ({ name, wrapper: node })),
    );
  }
  if (!isVariableDeclaration(node) || !isIdentifier(node.name)) {
    return Option.none();
  }
  const { name } = node;
  return pipe(
    Option.fromUndefinedOr(node.initializer),
    Option.map(unwrapped),
    Option.filter(isWrapperExpression),
    Option.map((wrapper) => ({ name, wrapper })),
  );
};

/**
 * Tells whether a function's form already changes the call, such as a generator or a type
 * predicate.
 */
const changesTheCall = (wrapper: Wrapper): boolean =>
  Predicate.isNotUndefined(wrapper.asteriskToken) ||
  Option.exists(
    Option.fromUndefinedOr(wrapper.type),
    (type) => type.kind === SyntaxKind.TypePredicate,
  ) ||
  pipe(
    wrapper.modifiers ?? [],
    Arr.some((modifier) => modifier.kind === SyntaxKind.AsyncKeyword),
  );

/** Reads the expression a function returns, when its body does nothing else. */
const returnedExpression = (wrapper: Wrapper): Option.Option<Expression> => {
  const { body } = wrapper;
  if (Predicate.isUndefined(body)) {
    return Option.none();
  }
  if (!isBlock(body)) {
    return Option.some(body);
  }
  if (body.statements.length !== SINGLE_STATEMENT) {
    return Option.none();
  }
  return pipe(
    Arr.head(body.statements),
    Option.filter((statement) => isReturnStatement(statement)),
    Option.flatMap((statement) => Option.fromUndefinedOr(statement.expression)),
  );
};

/** Describes a call that a function returns. */
const callForward = (call: CallExpression): Forward => ({
  node: call,
  callee: call.expression,
  kind: SignatureKind.Call,
  arguments: call.arguments,
  typed: Predicate.isNotUndefined(call.typeArguments),
  optional: Predicate.isNotUndefined(call.questionDotToken),
});

/** Describes the call or construction a function returns, if it returns one. */
const forwardOf = (expression: Expression): Option.Option<Forward> => {
  const inner = unwrapped(expression);
  if (isCallExpression(inner)) {
    return Option.some(callForward(inner));
  }
  if (isNewExpression(inner)) {
    return Option.some({
      node: inner,
      callee: inner.expression,
      kind: SignatureKind.Construct,
      arguments: inner.arguments ?? NO_ARGUMENTS,
      typed: Predicate.isNotUndefined(inner.typeArguments),
      optional: false,
    });
  }
  return Option.none();
};

/** Finds the identifier at the root of a callee such as a.b.c. */
const rootOf = (callee: Expression): Option.Option<Identifier> => {
  if (isIdentifier(callee)) {
    return Option.some(callee);
  }
  if (
    isPropertyAccessExpression(callee) &&
    Predicate.isUndefined(callee.questionDotToken) &&
    isIdentifier(callee.name)
  ) {
    return rootOf(callee.expression);
  }
  return Option.none();
};

/** Reads the name of a plain parameter, leaving out destructured, defaulted and this parameters. */
const parameterName = (parameter: ParameterDeclaration): Option.Option<string> => {
  const { name } = parameter;
  if (
    !isIdentifier(name) ||
    Predicate.isNotUndefined(parameter.initializer) ||
    name.text === THIS_PARAMETER
  ) {
    return Option.none();
  }
  return Option.some(name.text);
};

/** Tells whether a parameter collects the rest of the arguments. */
const isRest = (parameter: ParameterDeclaration): boolean =>
  Predicate.isNotUndefined(parameter.dotDotDotToken);

/** Tells whether an argument passes its parameter on as it came in. */
const forwardsParameter = ([parameter, name, argument]: readonly [
  ParameterDeclaration,
  string,
  Expression,
]): boolean => {
  if (!isRest(parameter)) {
    return isIdentifier(argument) && argument.text === name;
  }
  return (
    isSpreadElement(argument) &&
    isIdentifier(argument.expression) &&
    argument.expression.text === name
  );
};

/** Lists the parameters when every one of them is passed on in order. */
const forwardedNames = (wrapper: Wrapper, forward: Forward): Option.Option<readonly string[]> => {
  const { parameters } = wrapper;
  const names = pipe(parameters, Arr.map(parameterName), Arr.getSomes);
  if (names.length !== parameters.length || forward.arguments.length !== parameters.length) {
    return Option.none();
  }
  const triples = Arr.zipWith(
    Arr.zip(parameters, names),
    forward.arguments,
    ([parameter, name], argument) => [parameter, name, argument] as const,
  );
  return pipe(
    Option.some(names),
    Option.filter(() => pipe(triples, Arr.every(forwardsParameter))),
  );
};

/**
 * Tells whether the callee takes exactly the given number of parameters, so no default is filled
 * in.
 */
const calleeTakesExactly =
  (checker: Checker) =>
  (forward: Forward, count: number): boolean => {
    const signatures = checker.getSignaturesOfType(
      checker.getTypeAtLocation(forward.callee),
      forward.kind,
    );
    return (
      Arr.isReadonlyArrayNonEmpty(signatures) &&
      pipe(
        signatures,
        Arr.every(
          (signature) =>
            !signature.hasRestParameter &&
            signature.parameters.length === count &&
            !Arr.isReadonlyArrayNonEmpty(signature.typeParameters ?? []),
        ),
      )
    );
  };

/** Tells whether a declared return type equals the type of the forwarded call. */
const keepsTheReturnType =
  (checker: Checker) =>
  (wrapper: Wrapper, forward: Forward): boolean =>
    Option.match(Option.fromUndefinedOr(wrapper.type), {
      onNone: () => true,
      onSome: (type) =>
        checker.getTypeAtLocation(type).id === checker.getTypeAtLocation(forward.node).id,
    });

/** Tells whether a function has more than one declaration. */
const isOverloaded =
  (checker: Checker) =>
  (name: Identifier): boolean =>
    Option.exists(
      symbolAtLocation(checker)(name),
      (symbol) => symbol.declarations.length > SINGLE_DECLARATION,
    );

/** Tells whether the forwarded call goes to something other than the function or its parameters. */
const callsAnotherFunction = (
  { name }: Candidate,
  forward: Forward,
  names: readonly string[],
): boolean =>
  Option.exists(
    rootOf(forward.callee),
    (root) => root.text !== name.text && !names.includes(root.text),
  );

/** Decides whether a function only forwards its parameters unchanged to another function. */
const isPassThrough =
  (checker: Checker) =>
  (candidate: Candidate) =>
  (forward: Forward): boolean => {
    const { wrapper, name } = candidate;
    if (forward.typed || forward.optional) {
      return false;
    }
    const restForwarded = pipe(wrapper.parameters, Arr.some(isRest));
    return (
      Option.exists(forwardedNames(wrapper, forward), (names) =>
        callsAnotherFunction(candidate, forward, names),
      ) &&
      (restForwarded || calleeTakesExactly(checker)(forward, wrapper.parameters.length)) &&
      keepsTheReturnType(checker)(wrapper, forward) &&
      !isOverloaded(checker)(name)
    );
  };

/** Reports a candidate function that is a pass-through wrapper. */
const problemOf =
  (checker: Checker) =>
  (candidate: Candidate): Option.Option<Problem> => {
    if (changesTheCall(candidate.wrapper)) {
      return Option.none();
    }
    return pipe(
      returnedExpression(candidate.wrapper),
      Option.flatMap(forwardOf),
      Option.filter(isPassThrough(checker)(candidate)),
      Option.map((forward) =>
        problemAt({ rule: RULE, message: messageOf(forward.callee.getText()) })(candidate.name),
      ),
    );
  };

/**
 * Finds functions in a file that only pass their parameters on, so callers can call the target
 * directly.
 */
export const passThroughWrappersIn =
  (checker: Checker) =>
  (sourceFile: SourceFile): readonly Problem[] =>
    pipe(
      descendantsOf(sourceFile),
      Arr.map(candidateOf),
      Arr.getSomes,
      Arr.map(problemOf(checker)),
      Arr.getSomes,
    );
