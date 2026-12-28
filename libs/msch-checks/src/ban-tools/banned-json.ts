import { TS_WRAPPER_TYPE } from "@r_masseater/msch-vocabulary";
import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import { isJsonExtension } from "@r_masseater/msch-workspace/scanned-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse as parseScript } from "rolldown/utils";

import { argvMatchesAt, launchMatchesAt, runArrayMatches } from "./banned-matchers.ts";
import type { BannedMatcher, CommandMatch, RunArrayItem } from "./banned-matchers.ts";
import { argumentTextOf, startOf, stringArrayWords, unwrapExpression } from "./banned-scripts.ts";

/** @hime5 msch.banned-json.start */
const START = 0;

/** @hime5 msch.banned-json.wrap-offset */
const WRAP_OFFSET = 2;

/** @hime5 msch.banned-json.list-fields */
const JSON_LIST_FIELDS: Readonly<Record<string, string>> = {
  ArrayExpression: "elements",
  Program: "body",
};

/** @hime5 msch.banned-json.walk-context */
interface JsonWalkContext {
  readonly inScripts: boolean;
  readonly siblingArgs: readonly string[];
  readonly matcher: BannedMatcher;
  readonly recurse: (node: unknown, scripts: boolean) => readonly CommandMatch[];
}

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

const jsonNodeStart = (node: unknown): number => {
  if (isPlainRecord(node)) {
    return Math.max(START, startOf(node) - WRAP_OFFSET);
  }
  return START;
};

const jsonKeyStart = (prop: Readonly<Record<string, unknown>>): number => {
  const keyNode = prop["key"];
  if (isPlainRecord(keyNode)) {
    return Math.max(START, startOf(keyNode) - WRAP_OFFSET);
  }
  return Math.max(START, startOf(prop) - WRAP_OFFSET);
};

const isCommandPropertyValue = (raw: unknown): boolean => {
  if (Option.isSome(argumentTextOf(raw))) {
    return true;
  }
  const value = unwrapExpression(raw);
  return isPlainRecord(value) && value["type"] === "ArrayExpression";
};

const isJsonCommandProperty = (prop: unknown): boolean => {
  if (!isPlainRecord(prop) || prop["type"] !== "Property") {
    return false;
  }
  const key = jsonKeyOf(prop["key"]);
  const isCommandKey =
    Option.contains(key, "command") ||
    Option.contains(key, "entrypoint") ||
    Option.contains(key, "run");
  return isCommandKey && isCommandPropertyValue(prop["value"]);
};

const hasCommandField = (value: unknown): boolean => {
  const unwrapped = unwrapExpression(value);
  if (!isPlainRecord(unwrapped) || unwrapped["type"] !== "ObjectExpression") {
    return false;
  }
  const { properties } = unwrapped;
  return Arr.isArray(properties) && pipe(properties, Arr.some(isJsonCommandProperty));
};

const nonScalarRunArrayItem = (
  element: unknown,
  context: JsonWalkContext,
  options: {
    readonly inScripts: boolean;
    readonly collect: (elements: readonly unknown[]) => readonly RunArrayItem[];
  },
): RunArrayItem => {
  const unwrapped = unwrapExpression(element);
  if (
    isPlainRecord(unwrapped) &&
    unwrapped["type"] === "ArrayExpression" &&
    Arr.isArray(unwrapped["elements"])
  ) {
    return {
      kind: "other",
      matches: runArrayMatches(
        options.collect(unwrapped["elements"]),
        jsonNodeStart(element),
        context.matcher,
      ),
    };
  }
  return {
    kind: "other",
    matches: context.recurse(element, options.inScripts && !hasCommandField(element)),
  };
};

const jsonRunArrayItems = (
  elements: readonly unknown[],
  context: JsonWalkContext,
  inScripts: boolean,
): readonly RunArrayItem[] => {
  const collect = (nested: readonly unknown[]): readonly RunArrayItem[] =>
    jsonRunArrayItems(nested, context, inScripts);
  return pipe(
    elements,
    Arr.map((element): RunArrayItem =>
      Option.match(argumentTextOf(element), {
        onNone: (): RunArrayItem => nonScalarRunArrayItem(element, context, { inScripts, collect }),
        onSome: (text): RunArrayItem => ({ kind: "scalar", text, index: jsonNodeStart(element) }),
      }),
    ),
  );
};

const jsonScriptMatches = (
  entry: { readonly keyAt: number; readonly value: unknown },
  matcher: BannedMatcher,
  handlers: {
    readonly onArray: (elements: readonly unknown[]) => readonly CommandMatch[];
    readonly onOther: () => readonly CommandMatch[];
  },
): readonly CommandMatch[] => {
  const scalar = argumentTextOf(entry.value);
  if (Option.isSome(scalar)) {
    return launchMatchesAt(scalar.value, entry.keyAt, matcher);
  }
  const unwrapped = unwrapExpression(entry.value);
  if (isPlainRecord(unwrapped) && unwrapped["type"] === "ArrayExpression") {
    const { elements } = unwrapped;
    if (Arr.isArray(elements)) {
      return handlers.onArray(elements);
    }
  }
  return handlers.onOther();
};

const jsonRunValueMatches = (
  entry: { readonly keyAt: number; readonly value: unknown },
  context: JsonWalkContext,
): readonly CommandMatch[] =>
  jsonScriptMatches(entry, context.matcher, {
    onArray: (elements) =>
      runArrayMatches(jsonRunArrayItems(elements, context, false), entry.keyAt, context.matcher),
    onOther: () => context.recurse(entry.value, false),
  });

const walkScriptEntry = (
  entry: { readonly key: Option.Option<string>; readonly keyAt: number; readonly value: unknown },
  context: JsonWalkContext,
): readonly CommandMatch[] =>
  jsonScriptMatches(entry, context.matcher, {
    onArray: (elements) =>
      runArrayMatches(jsonRunArrayItems(elements, context, true), entry.keyAt, context.matcher),
    onOther: () => context.recurse(entry.value, !hasCommandField(entry.value)),
  });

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
  if (Option.contains(entry.key, "run")) {
    return jsonRunValueMatches(entry, context);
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

const walkJsonObject = (
  properties: readonly unknown[],
  context: Omit<JsonWalkContext, "siblingArgs">,
): readonly CommandMatch[] => {
  const withArgs: JsonWalkContext = {
    ...context,
    siblingArgs: jsonArgsInObject(properties),
  };
  return pipe(
    properties,
    Arr.flatMap((prop) => walkJsonProperty(prop, withArgs)),
  );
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
  if (kind === "ExpressionStatement" || kind === TS_WRAPPER_TYPE.parenthesizedExpression) {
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

export const isJsonFile = (name: string): boolean => isJsonExtension(extname(name));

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
