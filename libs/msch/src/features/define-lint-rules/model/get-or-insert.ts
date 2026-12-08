import { Array as Arr, Option, Schema, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

import {
  accessOf,
  accessesIn,
  bodyOf,
  calleeMatches,
  descendants,
  expressionOf,
  onlyStatement,
  parentOf,
  returnedText,
  sameEntry,
  textOfNode,
  typeOf,
} from "./get-or-insert-ast.ts";
import type { Access, Scope } from "./get-or-insert-ast.ts";

/**
 * Tells the author to read and seed a Map or WeakMap entry with getOrInsert or getOrInsertComputed
 * in one call.
 * @hime5 msch.get-or-insert.message
 */
const MESSAGE =
  "Use getOrInsert or getOrInsertComputed on the Map or WeakMap, so that reading a key and storing its first value is one call. Do not read the key and then set it by hand.";

/**
 * Count of exactly one, for the statement after a declaration and for a single store or return.
 * @hime5 msch.get-or-insert.one
 */
const ONE = 1;

/**
 * Distance from the end of a block to the statement before its final return.
 * @hime5 msch.get-or-insert.two
 */
const TWO = 2;

/**
 * Matches the Option constructors that wrap a possibly missing value read from a map.
 * @hime5 msch.get-or-insert.option-from
 */
const OPTION_FROM = /^(?:Option\.)?from(?:NullishOr|UndefinedOr|Nullable)$/u;

/**
 * Matches the Option call that supplies a fallback when the map has no entry.
 * @hime5 msch.get-or-insert.get-or-else
 */
const GET_OR_ELSE = /^(?:Option\.)?getOrElse$/u;

/**
 * Node kinds of a function literal that can be the fallback passed to getOrElse.
 * @hime5 msch.get-or-insert.functions
 */
const FUNCTIONS: readonly string[] = ["ArrowFunctionExpression", "FunctionExpression"];

/** Decodes an if statement without an else branch, the shape of a guard around a store. */
const decodeGuard = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("IfStatement"),
    test: Schema.Unknown,
    consequent: Schema.Unknown,
    alternate: Schema.Null,
  }),
);

/** Decodes a logical negation, as in a guard that checks the map lacks a key. */
const decodeNot = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("UnaryExpression"),
    operator: Schema.Literal("!"),
    argument: Schema.Unknown,
  }),
);

/** Shape of a variable declarator that binds a plain identifier to an initial value. */
const DeclaratorSchema = Schema.Struct({
  id: Schema.Struct({ type: Schema.Literal("Identifier"), name: Schema.String }),
  init: Schema.Unknown,
});

/** A variable declarator binding an identifier, as decoded from the syntax tree. */
type Declarator = typeof DeclaratorSchema.Type;

/** Decodes a variable declaration whose declarators all bind plain identifiers. */
const decodeDeclaration = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("VariableDeclaration"),
    declarations: Schema.Array(DeclaratorSchema),
  }),
);

/**
 * Decodes a nullish coalescing expression, which supplies a value when a map read comes back empty.
 */
const decodeNullish = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("LogicalExpression"),
    operator: Schema.Literal("??"),
    left: Schema.Unknown,
  }),
);

/** Reads the map entry an expression statement stores into with set. */
const storeOf =
  (scope: Scope) =>
  (statement: unknown): Option.Option<Access> =>
    pipe(expressionOf(statement), Option.flatMap(accessOf(scope)("set")));

/** Recognizes an if that sets a key only when the map does not have it yet. */
const isHasGuard = (scope: Scope, node: unknown): boolean =>
  pipe(
    decodeGuard(node),
    Option.exists((guard) => {
      const guarded = pipe(
        decodeNot(guard.test),
        Option.flatMap((not) => accessOf(scope)("has")(not.argument)),
      );
      const stored = pipe(onlyStatement(guard.consequent), Option.flatMap(storeOf(scope)));
      return Option.isSome(guarded) && Option.exists(stored, sameEntry(guarded.value));
    }),
  );

/** Tells whether a statement deletes the same map entry that was read. */
const deletes =
  (scope: Scope, read: Access) =>
  (statement: unknown): boolean =>
    pipe(
      expressionOf(statement),
      Option.flatMap(accessOf(scope)("delete")),
      Option.exists(sameEntry(read)),
    );

/** Tells whether a statement stores a variable back into the entry it was read from. */
const storesBack =
  (scope: Scope, read: Access, name: string) =>
  (statement: unknown): boolean =>
    Option.exists(
      storeOf(scope)(statement),
      (stored) => sameEntry(read)(stored) && Option.exists(stored.value, (value) => value === name),
    );

/**
 * Recognizes a declarator that reads an entry with a nullish fallback and later stores the result
 * back without deleting it.
 */
const fallsBack =
  (scope: Scope, later: readonly unknown[]) =>
  (declarator: Declarator): boolean =>
    pipe(
      decodeNullish(declarator.init),
      Option.flatMap((nullish) => accessOf(scope)("get")(nullish.left)),
      Option.exists(
        (read) =>
          pipe(later, Arr.some(storesBack(scope, read, declarator.id.name))) &&
          !pipe(later, Arr.some(deletes(scope, read))),
      ),
    );

/**
 * Finds the positions of declarations in a block that read an entry with a fallback and then store
 * it.
 */
const fallbackIndices = (scope: Scope, body: readonly unknown[]): readonly number[] =>
  pipe(
    body,
    Arr.map((statement, index) => {
      const fallsBackLater = fallsBack(scope, Arr.drop(body, index + ONE));
      return pipe(
        decodeDeclaration(statement),
        Option.map((declaration) => declaration.declarations),
        Option.filter(Arr.some(fallsBackLater)),
        Option.as(index),
      );
    }),
    Arr.getSomes,
  );

/**
 * How a memoizing function tests that a read value is present and which expression it returns then.
 */
interface CachedCheck {
  readonly test: (name: string) => string;
  readonly value: (name: string) => string;
}

/** Returns the variable name unchanged, for checks that test or return the bare variable. */
const itself = (name: string): string => name;

/**
 * Presence tests a memoizing function may use before returning the cached value, with the
 * expression it returns for each.
 * @hime5 msch.get-or-insert.cached-checks
 */
const CACHED_CHECKS: readonly CachedCheck[] = [
  { test: (name) => `${name} !== undefined`, value: itself },
  { test: (name) => `${name} != null`, value: itself },
  { test: (name) => `${name} !== null`, value: itself },
  { test: (name) => `Predicate.isNotUndefined(${name})`, value: itself },
  { test: (name) => `Predicate.isNotNullish(${name})`, value: itself },
  { test: itself, value: itself },
  { test: (name) => `Option.isSome(${name})`, value: (name) => `${name}.value` },
];

/** Recognizes a guard that returns the cached value when the read found one. */
const returnsCached =
  (scope: Scope, name: string) =>
  (statement: unknown): boolean =>
    pipe(
      decodeGuard(statement),
      Option.exists((guard) => {
        const tested = textOfNode(scope)(guard.test);
        const returned = pipe(onlyStatement(guard.consequent), Option.flatMap(returnedText(scope)));
        return pipe(
          CACHED_CHECKS,
          Arr.some(
            (check) =>
              Option.exists(tested, (found) => found === check.test(name)) &&
              Option.exists(returned, (found) => found === check.value(name)),
          ),
        );
      }),
    );

/** Looks through an Option constructor to the map read it wraps, or keeps the node as is. */
const unwrapOption =
  (scope: Scope) =>
  (node: unknown): unknown =>
    pipe(
      calleeMatches(scope)(OPTION_FROM)(node),
      Option.flatMap(Arr.head),
      Option.getOrElse(() => node),
    );

/** Tells whether a declarator reads the same entry that the block later stores. */
const readsCached =
  (scope: Scope, stored: Access) =>
  (declarator: Declarator): boolean =>
    pipe(
      unwrapOption(scope)(declarator.init),
      accessOf(scope)("get"),
      Option.exists(sameEntry(stored)),
    );

/** Recognizes a block that reads an entry and returns it right away when it is already present. */
const earlyReturn = (scope: Scope, body: readonly unknown[], stored: Access): boolean =>
  pipe(
    body,
    Arr.some((statement, index) =>
      pipe(
        decodeDeclaration(statement),
        Option.flatMap((declaration) => Arr.head(declaration.declarations)),
        Option.filter(readsCached(scope, stored)),
        Option.exists((declarator) =>
          Option.exists(Arr.get(body, index + ONE), returnsCached(scope, declarator.id.name)),
        ),
      ),
    ),
  );

/** Finds the entry a block stores just before it returns the stored value. */
const storedAndReturned = (scope: Scope, body: readonly unknown[]): Option.Option<Access> => {
  const returned = pipe(Arr.last(body), Option.flatMap(returnedText(scope)));
  return pipe(
    Arr.get(body, body.length - TWO),
    Option.flatMap(storeOf(scope)),
    Option.filter(
      (stored) => Option.isSome(returned) && Option.contains(stored.value, returned.value),
    ),
  );
};

/**
 * Finds the expression around a getOrElse fallback function, where the Option read of the map
 * happens.
 */
const optionRegion = (scope: Scope, block: unknown): Option.Option<unknown> =>
  pipe(
    parentOf(block),
    Option.filter((fn) => Arr.contains(FUNCTIONS, typeOf(fn))),
    Option.flatMap(parentOf),
    Option.filter((call) => Option.isSome(calleeMatches(scope)(GET_OR_ELSE)(call))),
    Option.flatMap(parentOf),
  );

/** Tells whether a node reads the stored entry through an Option constructor. */
const readsThroughOption =
  (scope: Scope, stored: Access) =>
  (node: unknown): boolean =>
    pipe(
      calleeMatches(scope)(OPTION_FROM)(node),
      Option.flatMap(Arr.head),
      Option.flatMap(accessOf(scope)("get")),
      Option.exists(sameEntry(stored)),
    );

/** Tells whether a region sets the stored entry exactly one time. */
const storesOnce =
  (scope: Scope, stored: Access) =>
  (region: unknown): boolean =>
    pipe(accessesIn(scope)("set")(region), Arr.filter(sameEntry(stored))).length === ONE;

/** Tells whether a block contains a single return statement. */
const returnsOnce = (scope: Scope, block: unknown): boolean =>
  pipe(
    descendants(scope.keys)(block),
    Arr.filter((node) => typeOf(node) === "ReturnStatement"),
  ).length === ONE;

/**
 * Recognizes a getOrElse fallback that computes, stores and returns the value missing from an
 * Option read of the map.
 */
const fallsBackInOption = (scope: Scope, block: unknown, stored: Access): boolean =>
  returnsOnce(scope, block) &&
  Option.exists(
    optionRegion(scope, block),
    (region) =>
      pipe(descendants(scope.keys)(region), Arr.some(readsThroughOption(scope, stored))) &&
      storesOnce(scope, stored)(region),
  );

/**
 * Recognizes a block that memoizes into a map by hand, by early return or by an Option fallback.
 */
const isMemoized = (scope: Scope, block: unknown): boolean =>
  pipe(
    bodyOf(block),
    Option.exists((body) =>
      Option.exists(storedAndReturned(scope, body), (stored) => {
        if (earlyReturn(scope, body, stored)) {
          return storesOnce(scope, stored)(block);
        }
        return fallsBackInOption(scope, block, stored);
      }),
    ),
  );

/**
 * Lint rule that reports hand-written read-then-set patterns on maps that getOrInsert replaces.
 * @hime5 msch.get-or-insert.rule
 */
export const getOrInsert: Rule = {
  meta: { type: "suggestion" },
  create: (context) => {
    const scope: Scope = { text: context.sourceCode.text, keys: context.sourceCode.visitorKeys };
    return {
      IfStatement: (node): void => {
        if (isHasGuard(scope, node)) {
          context.report({ node, message: MESSAGE });
        }
      },
      BlockStatement: (node): void => {
        for (const index of fallbackIndices(scope, node.body)) {
          for (const statement of Option.toArray(Arr.get(node.body, index))) {
            context.report({ node: statement, message: MESSAGE });
          }
        }
        if (isMemoized(scope, node)) {
          context.report({ node, message: MESSAGE });
        }
      },
    };
  },
};
