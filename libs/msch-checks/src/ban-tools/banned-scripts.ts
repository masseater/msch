import { launchesIn } from "@r_masseater/dravonel";
import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { JSX_MODULE_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { collectNodes } from "@r_masseater/msch-workspace/config-comments";
import { isPlainRecord } from "@r_masseater/msch-workspace/merge-value";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse as parseScript } from "rolldown/utils";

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

/** @hime5 msch.banned-scripts.whitespace */
const WHITESPACE = new Set([" ", "\t", "\n", "\r"]);

const hasWhitespace = (text: string): boolean =>
  Arr.some(Arr.fromIterable(text), (ch) => WHITESPACE.has(ch));

export const launchMatchesAt = (
  text: string,
  index: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap((launch) =>
      pipe(
        matcher.bannedLaunch(launch),
        Option.map((command): CommandMatch => ({ index, command })),
        Option.toArray,
      ),
    ),
  );

const literalValueOf = (node: unknown): Option.Option<string> => {
  if (!isPlainRecord(node)) {
    return Option.none();
  }
  if (node["type"] === "Literal" && Str.isString(node["value"])) {
    return Option.some(node["value"]);
  }
  if (
    node["type"] === "TemplateLiteral" &&
    Arr.isArray(node["expressions"]) &&
    node["expressions"].length === START &&
    Arr.isArray(node["quasis"])
  ) {
    return pipe(
      Arr.head(node["quasis"]),
      Option.filter(isPlainRecord),
      Option.flatMap((quasi) => Option.liftPredicate(quasi["value"], isPlainRecord)),
      Option.flatMap((value) => Option.liftPredicate(value["cooked"], Str.isString)),
    );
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

const isChildProcessMake = (node: Readonly<Record<string, unknown>>): boolean => {
  const obj = node["object"];
  const prop = node["property"];
  return (
    isPlainRecord(obj) &&
    isPlainRecord(prop) &&
    obj["name"] === "ChildProcess" &&
    prop["name"] === "make"
  );
};

const calleeKindOf = (node: unknown): CalleeKind => {
  if (!isPlainRecord(node)) {
    return "none";
  }
  if (node["type"] === "Identifier" && Str.isString(node["name"])) {
    return identifierCalleeKind(node["name"]);
  }
  if (node["type"] === "MemberExpression" && isChildProcessMake(node)) {
    return "spawn";
  }
  return "none";
};

const isShellTag = (tag: unknown): boolean => {
  if (!isPlainRecord(tag)) {
    return false;
  }
  if (tag["type"] === "Identifier") {
    return tag["name"] === "$";
  }
  if (tag["type"] === "MemberExpression" && isPlainRecord(tag["property"])) {
    return tag["property"]["name"] === "$";
  }
  return false;
};

const templateText = (quasi: unknown): string => {
  if (isPlainRecord(quasi)) {
    const { value } = quasi;
    if (isPlainRecord(value) && Str.isString(value["cooked"])) {
      return value["cooked"];
    }
  }
  return "";
};

const startOf = (node: Readonly<Record<string, unknown>>): number =>
  Option.getOrElse(Option.liftPredicate(node["start"], Predicate.isNumber), () => START);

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

const callMatch = (
  node: Readonly<Record<string, unknown>>,
  matcher: BannedMatcher,
): readonly CommandMatch[] => {
  const kind = calleeKindOf(node["callee"]);
  if (kind === "none" || !Arr.isArray(node["arguments"])) {
    return [];
  }
  return pipe(
    Arr.head(node["arguments"]),
    Option.flatMap(literalValueOf),
    Option.match({
      onNone: (): readonly CommandMatch[] => [],
      onSome: (first) => firstArgMatches({ kind, first, index: startOf(node) }, matcher),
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
