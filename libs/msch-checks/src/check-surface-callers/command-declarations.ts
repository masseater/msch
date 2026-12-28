import { childrenOf } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { parse } from "vite-plus";

import { isTsx } from "./caller-texts.ts";
import type { TextFile } from "./caller-texts.ts";

/** @hime5 msch.command-declarations.start */
const START = 0;

/**
 * @hime5 msch.command-declarations.safe-name
 * @internal
 */
export const SAFE_NAME = /^[a-z][a-z0-9-]*$/u;

/** @hime5 msch.command-declarations.entry-binding */
const ENTRY_BINDING = "command";

/** @hime5 msch.command-declarations.declared */
export interface Declared {
  readonly name: string;
  readonly index: number;
  readonly source: TextFile;
  readonly isRoot: boolean;
}

/** @hime5 msch.command-declarations.parsed-declarations */
export interface ParsedDeclarations {
  readonly commands: readonly Declared[];
  readonly flags: readonly Declared[];
}

/** @hime5 msch.command-declarations.member-call */
interface MemberCall {
  readonly object: unknown;
  readonly property: string;
  readonly args: readonly unknown[];
  readonly start: number;
}

/** @hime5 msch.command-declarations.parse-context */
interface ParseContext {
  readonly source: TextFile;
  readonly runBindings: ReadonlySet<string>;
}

/** @hime5 msch.command-declarations.empty-declarations */
const EMPTY_DECLARATIONS: ParsedDeclarations = { commands: [], flags: [] };

const nodeString = (node: unknown, type: string, key: string): Option.Option<string> => {
  if (Predicate.isReadonlyObject(node) && node["type"] === type && Predicate.isString(node[key])) {
    return Option.some(node[key]);
  }
  return Option.none();
};

const identifierName = (node: unknown): Option.Option<string> =>
  nodeString(node, "Identifier", "name");

const memberCallParts = (node: unknown): Option.Option<MemberCall> => {
  if (!Predicate.isReadonlyObject(node) || node["type"] !== "CallExpression") {
    return Option.none();
  }
  const { callee, arguments: args, start: rawStart } = node;
  if (!Predicate.isReadonlyObject(callee) || callee["type"] !== "MemberExpression") {
    return Option.none();
  }
  const property = identifierName(callee["property"]);
  if (Option.isNone(property) || !Arr.isArray(args)) {
    return Option.none();
  }
  const start = Option.getOrElse(Option.liftPredicate(rawStart, Predicate.isNumber), () => START);
  return Option.some({ object: callee["object"], property: property.value, args, start });
};

const isCommandRunCall = (arg: unknown): boolean =>
  Option.exists(
    memberCallParts(arg),
    ({ object: inner, property: prop }) =>
      Option.contains(identifierName(inner), "Command") && prop === "run",
  );

const runBindingInCall = (node: unknown): Option.Option<string> => {
  const call = memberCallParts(node);
  if (Option.isNone(call)) {
    return Option.none();
  }
  const { object, property, args } = call.value;
  const objectName = identifierName(object);
  if (Option.contains(objectName, "Command") && property === "run") {
    return pipe(Arr.head(args), Option.flatMap(identifierName));
  }
  if (property === "pipe" && pipe(args, Arr.some(isCommandRunCall))) {
    return objectName;
  }
  return Option.none();
};

const collectRunBindings = (node: unknown): readonly string[] => [
  ...Option.toArray(runBindingInCall(node)),
  ...pipe(childrenOf(node), Arr.flatMap(collectRunBindings)),
];

const declarationInCall = (
  context: ParseContext,
  call: MemberCall,
  binding: Option.Option<string>,
): ParsedDeclarations => {
  const objectName = identifierName(call.object);
  const firstName = pipe(
    Arr.head(call.args),
    Option.flatMap((arg) => nodeString(arg, "Literal", "value")),
    Option.filter((name) => SAFE_NAME.test(name)),
  );
  if (Option.isNone(firstName)) {
    return EMPTY_DECLARATIONS;
  }
  if (Option.contains(objectName, "Command") && call.property === "make") {
    const isRoot = Option.exists(
      binding,
      (name) => name === ENTRY_BINDING || context.runBindings.has(name),
    );
    return {
      commands: [{ name: firstName.value, index: call.start, source: context.source, isRoot }],
      flags: [],
    };
  }
  if (
    Option.contains(objectName, "Flag") &&
    Option.exists(Str.charAt(START)(call.property), (first) => first >= "A" && first <= "Z")
  ) {
    return {
      commands: [],
      flags: [{ name: firstName.value, index: call.start, source: context.source, isRoot: false }],
    };
  }
  return EMPTY_DECLARATIONS;
};

/** @internal */
export const mergeDeclarations = (items: readonly ParsedDeclarations[]): ParsedDeclarations => ({
  commands: pipe(
    items,
    Arr.flatMap(({ commands }) => commands),
  ),
  flags: pipe(
    items,
    Arr.flatMap(({ flags }) => flags),
  ),
});

const collectDeclarations = (
  context: ParseContext,
  node: unknown,
  binding: Option.Option<string>,
): ParsedDeclarations => {
  if (Predicate.isReadonlyObject(node) && node["type"] === "VariableDeclarator") {
    return collectDeclarations(context, node["init"], identifierName(node["id"]));
  }
  if (Predicate.isReadonlyObject(node) && node["type"] === "AssignmentExpression") {
    return collectDeclarations(context, node["right"], identifierName(node["left"]));
  }
  const call = memberCallParts(node);
  const direct = Option.match(call, {
    onNone: () => EMPTY_DECLARATIONS,
    onSome: (found) => declarationInCall(context, found, binding),
  });
  const recurse = (child: unknown): ParsedDeclarations =>
    collectDeclarations(context, child, Option.none());
  if (Option.isSome(call) && call.value.property === "pipe") {
    return mergeDeclarations([
      direct,
      collectDeclarations(context, call.value.object, binding),
      ...pipe(call.value.args, Arr.map(recurse)),
    ]);
  }
  return mergeDeclarations([direct, ...pipe(childrenOf(node), Arr.map(recurse))]);
};

/** @internal */
export const declarationsIn = Effect.fn(function* declarationsIn(source: TextFile) {
  if (!Str.includes("Command.")(source.text) && !Str.includes("Flag.")(source.text)) {
    return EMPTY_DECLARATIONS;
  }
  const parsed = yield* Effect.promise(() => {
    if (isTsx(source)) {
      return parse(source.file, source.text, { lang: "tsx" });
    }
    return parse(source.file, source.text, { lang: "ts" });
  });
  const runBindings = new Set(collectRunBindings(parsed.program));
  return collectDeclarations({ source, runBindings }, parsed.program, Option.none());
});
