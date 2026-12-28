import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS, TS_WRAPPER_TYPES } from "@r_masseater/msch-vocabulary";
import { collectNodes } from "@r_masseater/msch-workspace/config-comments";
import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse as parseScript } from "rolldown/utils";

import { argvMatchesAt, launchMatchesAt } from "./banned-native.ts";
import type { BannedMatcher, CommandMatch } from "./banned-native.ts";

/** @hime5 msch.banned-scripts.js-extensions */
const JS_EXTENSIONS: ReadonlySet<string> = new Set([
  ...SCRIPT_EXTENSIONS,
  ...JSX_MODULE_EXTENSIONS,
]);

/** @hime5 msch.banned-scripts.spawn-callees */
const SPAWN_CALLEES = new Set([
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "execa",
  "execaSync",
]);

/** @hime5 msch.banned-scripts.exec-callees */
const EXEC_CALLEES = new Set(["exec", "execSync", "execaCommand"]);

/** @hime5 msch.banned-scripts.start */
const START = 0;

/** @hime5 msch.banned-scripts.second-arg */
const SECOND_ARG = 1;

/** @hime5 msch.banned-scripts.whitespace */
const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);

const hasWhitespace = (text: string): boolean =>
  Arr.some(Arr.fromIterable(text), (ch) => WHITESPACE.has(ch));

const templateText = (quasi: unknown): string => {
  if (isPlainRecord(quasi) && isPlainRecord(quasi["value"])) {
    const { value } = quasi;
    if (Str.isString(value["cooked"])) {
      return value["cooked"];
    }
    if (Str.isString(value["raw"])) {
      return value["raw"];
    }
  }
  return "";
};

/** @hime5 msch.banned-scripts.wrapper-expressions */
const WRAPPER_EXPRESSIONS: ReadonlySet<string> = new Set(TS_WRAPPER_TYPES);

const unwrapExpression = (node: unknown): unknown => {
  if (isPlainRecord(node) && Str.isString(node["type"]) && WRAPPER_EXPRESSIONS.has(node["type"])) {
    return unwrapExpression(node["expression"]);
  }
  return node;
};

const argumentTextOf = (raw: unknown): Option.Option<string> => {
  const node = unwrapExpression(raw);
  if (!isPlainRecord(node)) {
    return Option.none();
  }
  if (node["type"] === "Literal" && Str.isString(node["value"])) {
    return Option.some(node["value"]);
  }
  if (node["type"] === "TemplateLiteral" && Arr.isArray(node["quasis"])) {
    return Option.some(pipe(node["quasis"], Arr.map(templateText), Arr.join("_")));
  }
  return Option.none();
};

/** @hime5 msch.banned-scripts.callee-kind */
type CalleeKind = "spawn" | "exec" | "none";

const identifierCalleeKind = (name: string): CalleeKind => {
  if (SPAWN_CALLEES.has(name)) {
    return "spawn";
  }
  if (EXEC_CALLEES.has(name)) {
    return "exec";
  }
  return "none";
};

const propertyNameOf = (node: Readonly<Record<string, unknown>>): Option.Option<string> => {
  const { computed } = node;
  const property = unwrapExpression(node["property"]);
  if (!isPlainRecord(property)) {
    return Option.none();
  }
  if (computed !== true && Str.isString(property["name"])) {
    return Option.some(property["name"]);
  }
  if (computed === true) {
    return argumentTextOf(property);
  }
  return Option.none();
};

const endsWithChildProcess = (node: unknown): boolean => {
  if (!isPlainRecord(node)) {
    return false;
  }
  if (node["type"] === "Identifier") {
    return node["name"] === "ChildProcess";
  }
  if (node["type"] === "MemberExpression") {
    return Option.contains(propertyNameOf(node), "ChildProcess");
  }
  return false;
};

const isChildProcessMake = (node: Readonly<Record<string, unknown>>): boolean =>
  endsWithChildProcess(unwrapExpression(node["object"])) &&
  Option.contains(propertyNameOf(node), "make");

const memberCalleeKind = (node: Readonly<Record<string, unknown>>): CalleeKind => {
  if (isChildProcessMake(node)) {
    return "spawn";
  }
  return pipe(
    propertyNameOf(node),
    Option.match({ onNone: () => "none", onSome: identifierCalleeKind }),
  );
};

const calleeKindOf = (raw: unknown): CalleeKind => {
  const node = unwrapExpression(raw);
  if (!isPlainRecord(node)) {
    return "none";
  }
  if (node["type"] === "SequenceExpression" && Arr.isArray(node["expressions"])) {
    return pipe(
      Arr.last(node["expressions"]),
      Option.match({ onNone: (): CalleeKind => "none", onSome: calleeKindOf }),
    );
  }
  if (node["type"] === "Identifier" && Str.isString(node["name"])) {
    return identifierCalleeKind(node["name"]);
  }
  if (node["type"] === "MemberExpression") {
    return memberCalleeKind(node);
  }
  return "none";
};

const isShellTag = (raw: unknown): boolean => {
  const tag = unwrapExpression(raw);
  if (!isPlainRecord(tag)) {
    return false;
  }
  if (tag["type"] === "Identifier") {
    return tag["name"] === "$";
  }
  if (tag["type"] === "MemberExpression") {
    return Option.contains(propertyNameOf(tag), "$");
  }
  return false;
};

const startOf = (node: Readonly<Record<string, unknown>>): number =>
  Option.getOrElse(Option.liftPredicate(node["start"], Predicate.isNumber), () => START);

const argWordsOf = (raw: unknown): Option.Option<readonly string[]> => {
  const node = unwrapExpression(raw);
  if (
    !isPlainRecord(node) ||
    node["type"] !== "ArrayExpression" ||
    !Arr.isArray(node["elements"])
  ) {
    return Option.none();
  }
  return Option.some(
    pipe(
      node["elements"],
      Arr.map((element) => Option.getOrElse(argumentTextOf(element), () => "_")),
    ),
  );
};

const firstArgMatches = (
  call: { readonly kind: CalleeKind; readonly first: string; readonly index: number },
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (call.kind === "exec" || hasWhitespace(call.first)) {
    return launchMatchesAt(call.first, call.index, matcher);
  }
  if (matcher.isBannedProgram(call.first)) {
    return [{ index: call.index, command: call.first }];
  }
  return [];
};

const spawnCallMatches = (
  call: { readonly first: string; readonly argsNode: unknown; readonly index: number },
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const words = argWordsOf(call.argsNode);
  if (Option.isSome(words)) {
    return argvMatchesAt([call.first, ...words.value], call.index, matcher);
  }
  return firstArgMatches({ kind: "spawn", first: call.first, index: call.index }, matcher);
};

const callMatch = (
  node: Readonly<Record<string, unknown>>,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const kind = calleeKindOf(node["callee"]);
  const args = node["arguments"];
  if (kind === "none" || !Arr.isArray(args)) {
    return [];
  }
  const index = startOf(node);
  return pipe(
    Arr.head(args),
    Option.flatMap(argumentTextOf),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (first) => {
        if (kind === "spawn") {
          return spawnCallMatches({ first, argsNode: args[SECOND_ARG], index }, matcher);
        }
        return firstArgMatches({ kind, first, index }, matcher);
      },
    }),
  );
};

const taggedTemplateMatch = (
  node: Readonly<Record<string, unknown>>,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (
    !isShellTag(node["tag"]) ||
    !isPlainRecord(node["quasi"]) ||
    !Arr.isArray(node["quasi"]["quasis"])
  ) {
    return [];
  }
  const text = pipe(node["quasi"]["quasis"], Arr.map(templateText), Arr.join("_"));
  return launchMatchesAt(text, startOf(node), matcher);
};

const isInterestingJsNode = (value: unknown): value is Readonly<Record<string, unknown>> =>
  isPlainRecord(value) &&
  (value["type"] === "CallExpression" || value["type"] === "TaggedTemplateExpression");

const jsonKeyOf = (keyNode: unknown): Option.Option<string> => {
  if (!isPlainRecord(keyNode)) {
    return Option.none();
  }
  if (keyNode["type"] === "Literal" && Str.isString(keyNode["value"])) {
    return Option.some(keyNode["value"]);
  }
  if (keyNode["type"] === "Identifier" && Str.isString(keyNode["name"])) {
    return Option.some(keyNode["name"]);
  }
  return Option.none();
};

const stringArrayWords = (node: unknown): Option.Option<readonly string[]> => {
  const unwrapped = unwrapExpression(node);
  if (!isPlainRecord(unwrapped) || unwrapped["type"] !== "ArrayExpression") {
    return Option.none();
  }
  const { elements } = unwrapped;
  if (!Arr.isArray(elements)) {
    return Option.none();
  }
  const hasText = pipe(
    elements,
    Arr.some((el) => Option.isSome(argumentTextOf(el))),
  );
  if (!hasText) {
    return Option.none();
  }
  return Option.some(
    pipe(
      elements,
      Arr.map((el) => Option.getOrElse(argumentTextOf(el), () => "_")),
    ),
  );
};

const jsonScalarCommandMatches = (
  entry: { readonly command: string; readonly keyAt: number },
  siblingArgs: readonly string[],
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (Arr.isReadonlyArrayNonEmpty(siblingArgs)) {
    return argvMatchesAt([entry.command, ...siblingArgs], entry.keyAt, matcher);
  }
  if (matcher.isBannedProgram(entry.command)) {
    return [{ index: entry.keyAt, command: entry.command }];
  }
  return launchMatchesAt(entry.command, entry.keyAt, matcher);
};

const jsonCommandValueMatches = (
  entry: { readonly value: unknown; readonly keyAt: number },
  siblingArgs: readonly string[],
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const scalar = argumentTextOf(entry.value);
  if (Option.isSome(scalar)) {
    return jsonScalarCommandMatches(
      { command: scalar.value, keyAt: entry.keyAt },
      siblingArgs,
      matcher,
    );
  }
  const words = stringArrayWords(entry.value);
  if (Option.isSome(words)) {
    return argvMatchesAt([...words.value, ...siblingArgs], entry.keyAt, matcher);
  }
  return [];
};

/** @hime5 msch.banned-scripts.wrap-offset */
const WRAP_OFFSET = 2;

const jsonKeyStart = (prop: Readonly<Record<string, unknown>>): number => {
  const keyNode = prop["key"];
  if (isPlainRecord(keyNode)) {
    return Math.max(START, startOf(keyNode) - WRAP_OFFSET);
  }
  return Math.max(START, startOf(prop) - WRAP_OFFSET);
};

/** @hime5 msch.banned-scripts.json-walk-context */
interface JsonWalkContext {
  readonly inScripts: boolean;
  readonly siblingArgs: readonly string[];
  readonly matcher: BannedMatcher;
  readonly recurse: (node: unknown, scripts: boolean) => readonly CommandMatch[];
}

const walkScriptEntry = (
  entry: { readonly key: Option.Option<string>; readonly keyAt: number; readonly value: unknown },
  context: JsonWalkContext,
): readonly CommandMatch[] => {
  const scalar = argumentTextOf(entry.value);
  if (Option.isSome(scalar)) {
    return launchMatchesAt(scalar.value, entry.keyAt, context.matcher);
  }
  const words = stringArrayWords(entry.value);
  if (Option.isSome(words)) {
    return argvMatchesAt(words.value, entry.keyAt, context.matcher);
  }
  return context.recurse(entry.value, true);
};

const walkJsonEntry = (
  entry: { readonly key: Option.Option<string>; readonly keyAt: number; readonly value: unknown },
  context: JsonWalkContext,
): readonly CommandMatch[] => {
  if (context.inScripts) {
    return walkScriptEntry(entry, context);
  }
  if (Option.contains(entry.key, "scripts")) {
    return context.recurse(entry.value, true);
  }
  if (Option.contains(entry.key, "command") || Option.contains(entry.key, "entrypoint")) {
    return [
      ...jsonCommandValueMatches(entry, context.siblingArgs, context.matcher),
      ...context.recurse(entry.value, false),
    ];
  }
  return context.recurse(entry.value, false);
};

const jsonArgsInObject = (properties: readonly unknown[]): readonly string[] =>
  pipe(
    properties,
    Arr.findFirst(
      (prop): prop is Readonly<Record<string, unknown>> =>
        isPlainRecord(prop) &&
        prop["type"] === "Property" &&
        Option.contains(jsonKeyOf(prop["key"]), "args"),
    ),
    Option.flatMap((prop) => stringArrayWords(prop["value"])),
    Option.getOrElse((): readonly string[] => []),
  );

const walkJsonProperty = (prop: unknown, context: JsonWalkContext): readonly CommandMatch[] => {
  if (!isPlainRecord(prop) || prop["type"] !== "Property") {
    return [];
  }
  const { key: keyNode, value } = prop;
  return walkJsonEntry({ key: jsonKeyOf(keyNode), keyAt: jsonKeyStart(prop), value }, context);
};

const isJsonCommandProperty = (prop: unknown): boolean => {
  if (!isPlainRecord(prop) || prop["type"] !== "Property") {
    return false;
  }
  const key = jsonKeyOf(prop["key"]);
  return Option.contains(key, "command") || Option.contains(key, "entrypoint");
};

const nextInScripts = (inScripts: boolean, properties: readonly unknown[]): boolean => {
  if (!inScripts) {
    return false;
  }
  return !pipe(properties, Arr.some(isJsonCommandProperty));
};

const walkJsonObject = (
  properties: readonly unknown[],
  context: Omit<JsonWalkContext, "siblingArgs">,
): readonly CommandMatch[] => {
  const withArgs: JsonWalkContext = {
    ...context,
    inScripts: nextInScripts(context.inScripts, properties),
    siblingArgs: jsonArgsInObject(properties),
  };
  return pipe(
    properties,
    Arr.flatMap((prop) => walkJsonProperty(prop, withArgs)),
  );
};

/** @hime5 msch.banned-scripts.json-list-fields */
const JSON_LIST_FIELDS: Readonly<Record<string, string>> = {
  ArrayExpression: "elements",
  Program: "body",
};

const jsonChildren = (
  kind: string,
  node: Readonly<Record<string, unknown>>,
): readonly unknown[] => {
  const listField = Option.fromUndefinedOr(JSON_LIST_FIELDS[kind]);
  if (Option.isSome(listField)) {
    const value = node[listField.value];
    if (Arr.isArray(value)) {
      return value;
    }
  }
  if (kind === "ExpressionStatement" || kind === "ParenthesizedExpression") {
    return [node["expression"]];
  }
  return [];
};

const walkJsonNode = (
  node: unknown,
  inScripts: boolean,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  if (!isPlainRecord(node) || typeof node["type"] !== "string") {
    return [];
  }
  const kind = node["type"];
  if (kind === "ObjectExpression" && Arr.isArray(node["properties"])) {
    return walkJsonObject(node["properties"], {
      inScripts,
      matcher,
      recurse: (child, scripts) => walkJsonNode(child, scripts, matcher),
    });
  }
  return pipe(
    jsonChildren(kind, node),
    Arr.flatMap((child) => walkJsonNode(child, inScripts, matcher)),
  );
};

export const jsonMatchesIn = (
  name: string,
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> =>
  Effect.tryPromise({
    try: () => parseScript(`${name}.ts`, `(\n${source}\n)`),
    catch: (): readonly CommandMatch[] => [],
  }).pipe(
    Effect.match({
      onFailure: (empty) => empty,
      onSuccess: ({ program }) => walkJsonNode(program, false, matcher),
    }),
  );

export const isJsFile = (name: string): boolean => JS_EXTENSIONS.has(extname(name));

export const jsMatchesIn = (
  target: { readonly name: string; readonly isConfig: boolean },
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> =>
  Effect.tryPromise({
    try: () => parseScript(target.name, source),
    catch: (): readonly CommandMatch[] => [],
  }).pipe(
    Effect.match({
      onFailure: (empty) => empty,
      onSuccess: ({ program }): readonly CommandMatch[] => {
        if (target.isConfig) {
          return pipe(
            stringsIn(program),
            Arr.flatMap(({ text, start }) => launchMatchesAt(text, start, matcher)),
          );
        }
        return pipe(
          collectNodes(isInterestingJsNode)(program),
          Arr.flatMap((node) => {
            if (node["type"] === "CallExpression") {
              return callMatch(node, matcher);
            }
            return taggedTemplateMatch(node, matcher);
          }),
        );
      },
    }),
  );
