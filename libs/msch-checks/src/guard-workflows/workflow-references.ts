import type { defineRule } from "@r_masseater/fu4";
import { YAML_EXTENSIONS } from "@r_masseater/msch-vocabulary";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { indexFrom } from "@r_masseater/msch-workspace/text-position";
import { includesAny, startsWithAny } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { childOf, descend, entriesOf, itemsOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

type YamlNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["yaml"]
>;

/** @hime5 msch.workflow-references.root */
const ROOT = ".";

/** @hime5 msch.workflow-references.local */
const LOCAL = "./";

/** @hime5 msch.workflow-references.self-repository */
const SELF_REPOSITORY = "$/";

/** @hime5 msch.workflow-references.negation */
const NEGATION = "!";

/** @hime5 msch.workflow-references.separator */
const SEPARATOR = "/";

/** @hime5 msch.workflow-references.line */
const LINE = "\n";

/** @hime5 msch.workflow-references.unresolved-markers */
const UNRESOLVED_MARKERS = ["${{", "$", "{"];

/** @hime5 msch.workflow-references.absolute-markers */
const ABSOLUTE_MARKERS = ["/", "~"];

/** @hime5 msch.workflow-references.file-input-suffix */
const FILE_INPUT_SUFFIX = "-file";

/** @hime5 msch.workflow-references.dependency-path-input */
const DEPENDENCY_PATH_INPUT = "cache-dependency-path";

/** @hime5 msch.workflow-references.filter-keys */
const FILTER_KEYS = ["paths", "paths-ignore"];

/** @hime5 msch.workflow-references.script */
const SCRIPT_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".sh"]);

/** @hime5 msch.workflow-references.script-chars */
const SCRIPT_CHARS = new Set(
  Str.split("")("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.@/-"),
);

/** @hime5 msch.workflow-references.start */
const START = 0;

/** @hime5 msch.workflow-references.step-one */
const STEP = 1;

/** @hime5 msch.workflow-references.hash-files-name */
const HASH_FILES_NAME = "hashfiles";

/** @hime5 msch.workflow-references.expression-open */
const EXPRESSION_OPEN = "${{";

/** @hime5 msch.workflow-references.expression-close */
const EXPRESSION_CLOSE = "}}";

/** @hime5 msch.workflow-references.whitespace */
const WHITESPACE = new Set([" ", "\t", "\r", "\n"]);

/** @hime5 msch.workflow-references.word-chars */
const WORD_CHARS = new Set(
  Str.split("")("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_"),
);

const isScriptToken = (token: string): boolean => {
  const ext = extname(token);
  if (!SCRIPT_EXTENSIONS.has(ext)) {
    return false;
  }
  const stem = Str.slice(START, token.length - ext.length)(token);
  return Str.isNonEmpty(stem) && Arr.every(Arr.fromIterable(stem), (ch) => SCRIPT_CHARS.has(ch));
};

const scriptTokensIn = (text: string): readonly string[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap((launch) => [...launch.words, ...launch.redirects]),
    Arr.flatMap((token) => [token, ...Str.split("=")(token)]),
    Arr.filter(isScriptToken),
    Arr.dedupe,
  );

/** @hime5 msch.workflow-references.expr-token */
type ExprToken =
  | { readonly kind: "ident"; readonly lower: string }
  | { readonly kind: "string"; readonly text: string }
  | { readonly kind: "lparen" }
  | { readonly kind: "rparen" }
  | { readonly kind: "comma" }
  | { readonly kind: "dot" }
  | { readonly kind: "other" };

/** @hime5 msch.workflow-references.string-step */
type StringStep =
  | { readonly kind: "continue"; readonly emitted: string; readonly next: number }
  | { readonly kind: "done"; readonly next: number };

const nextStringStep = (text: string, cursor: number): StringStep => {
  const ch = text[cursor] ?? "";
  if (ch === "'" && text[cursor + STEP] === "'") {
    return { kind: "continue", emitted: "'", next: cursor + STEP + STEP };
  }
  if (ch === "'") {
    return { kind: "done", next: cursor + STEP };
  }
  return { kind: "continue", emitted: ch, next: cursor + STEP };
};

const scanStringToken = (
  text: string,
  from: number,
): Option.Option<{ readonly token: ExprToken; readonly next: number }> => {
  let cursor = from + STEP;
  let value = "";
  while (cursor < text.length) {
    const step = nextStringStep(text, cursor);
    if (step.kind === "done") {
      return Option.some({ token: { kind: "string", text: value }, next: step.next });
    }
    value = `${value}${step.emitted}`;
    cursor = step.next;
  }
  return Option.none();
};

const scanIdentToken = (
  text: string,
  from: number,
): { readonly token: ExprToken; readonly next: number } => {
  let cursor = from;
  while (cursor < text.length && WORD_CHARS.has(text[cursor] ?? "")) {
    cursor += STEP;
  }
  return {
    token: { kind: "ident", lower: Str.toLowerCase(Str.slice(from, cursor)(text)) },
    next: cursor,
  };
};

/** @hime5 msch.workflow-references.punctuation-tokens */
const PUNCTUATION_TOKENS = new Map<string, ExprToken>([
  ["(", { kind: "lparen" }],
  [")", { kind: "rparen" }],
  [",", { kind: "comma" }],
  [".", { kind: "dot" }],
]);

const nextExprToken = (
  text: string,
  cursor: number,
): Option.Option<{ readonly token: ExprToken; readonly next: number }> => {
  const ch = text[cursor] ?? "";
  if (ch === "'") {
    return scanStringToken(text, cursor);
  }
  const punct = Option.fromUndefinedOr(PUNCTUATION_TOKENS.get(ch));
  if (Option.isSome(punct)) {
    return Option.some({ token: punct.value, next: cursor + STEP });
  }
  if (WORD_CHARS.has(ch)) {
    return Option.some(scanIdentToken(text, cursor));
  }
  return Option.some({ token: { kind: "other" }, next: cursor + STEP });
};

const skipExprWhitespace = (text: string, from: number): number => {
  let cursor = from;
  while (cursor < text.length && WHITESPACE.has(text[cursor] ?? "")) {
    cursor += STEP;
  }
  return cursor;
};

const tokenizeExpression = (text: string): readonly ExprToken[] => {
  const tokens: ExprToken[] = [];
  let cursor = skipExprWhitespace(text, START);
  while (cursor < text.length) {
    const next = nextExprToken(text, cursor);
    if (Option.isNone(next)) {
      return tokens;
    }
    tokens.push(next.value.token);
    cursor = skipExprWhitespace(text, next.value.next);
  }
  return tokens;
};

const literalArgFrom = (argTokens: readonly ExprToken[]): Option.Option<string> => {
  const only = Arr.head(argTokens);
  if (argTokens.length === STEP && Option.isSome(only) && only.value.kind === "string") {
    return Option.some(only.value.text);
  }
  return Option.none();
};

/** @hime5 msch.workflow-references.arg-scan-state */
interface ArgScanState {
  readonly found: readonly string[];
  readonly current: readonly ExprToken[];
  readonly depth: number;
}

const nextArgScanState = (state: ArgScanState, token: ExprToken): ArgScanState => {
  if (token.kind === "lparen") {
    return { ...state, depth: state.depth + STEP, current: [...state.current, token] };
  }
  if (token.kind === "rparen") {
    const depth = state.depth - STEP;
    if (depth === START) {
      return {
        depth,
        found: [...state.found, ...Option.toArray(literalArgFrom(state.current))],
        current: [],
      };
    }
    return { ...state, depth, current: [...state.current, token] };
  }
  if (token.kind === "comma" && state.depth === STEP) {
    return {
      ...state,
      found: [...state.found, ...Option.toArray(literalArgFrom(state.current))],
      current: [],
    };
  }
  return { ...state, current: [...state.current, token] };
};

const directStringArgsOf = (
  tokens: readonly ExprToken[],
  openArgIndex: number,
): readonly string[] => {
  let state: ArgScanState = { found: [], current: [], depth: STEP };
  for (let index = openArgIndex; index < tokens.length && state.depth > START; index += STEP) {
    const token = Arr.get(tokens, index);
    if (Option.isNone(token)) {
      return state.found;
    }
    state = nextArgScanState(state, token.value);
  }
  return state.found;
};

const isHashFilesCall = (tokens: readonly ExprToken[], index: number): boolean => {
  const current = Arr.get(tokens, index);
  const next = Arr.get(tokens, index + STEP);
  const prev = Arr.get(tokens, index - STEP);
  return (
    Option.exists(current, (token) => token.kind === "ident" && token.lower === HASH_FILES_NAME) &&
    Option.exists(next, (token) => token.kind === "lparen") &&
    !Option.exists(prev, (token) => token.kind === "dot")
  );
};

const nextExpressionCursor = (
  text: string,
  cursor: number,
  inQuote: boolean,
): { readonly cursor: number; readonly inQuote: boolean; readonly closed: boolean } => {
  const ch = text[cursor];
  if (inQuote && ch === "'" && text[cursor + STEP] === "'") {
    return { cursor: cursor + STEP + STEP, inQuote, closed: false };
  }
  if (ch === "'") {
    return { cursor: cursor + STEP, inQuote: !inQuote, closed: false };
  }
  if (!inQuote && Str.startsWith(EXPRESSION_CLOSE)(Str.slice(cursor)(text))) {
    return { cursor, inQuote, closed: true };
  }
  return { cursor: cursor + STEP, inQuote, closed: false };
};

const expressionEndOf = (text: string, from: number): Option.Option<number> => {
  let state = { cursor: from, inQuote: false, closed: false };
  while (state.cursor < text.length) {
    state = nextExpressionCursor(text, state.cursor, state.inQuote);
    if (state.closed) {
      return Option.some(state.cursor);
    }
  }
  return Option.none();
};

const nextExpressionSpan = (
  text: string,
  cursor: number,
): Option.Option<{ readonly span: string; readonly next: number }> => {
  const openAt = indexFrom(text, EXPRESSION_OPEN, cursor);
  if (Option.isNone(openAt)) {
    return Option.none();
  }
  const bodyStart = openAt.value + EXPRESSION_OPEN.length;
  return Option.map(expressionEndOf(text, bodyStart), (closeAt) => ({
    span: Str.slice(bodyStart, closeAt)(text),
    next: closeAt + EXPRESSION_CLOSE.length,
  }));
};

const expressionSpansIn = (text: string): readonly string[] => {
  const spans: string[] = [];
  let cursor = START;
  while (cursor < text.length) {
    const found = nextExpressionSpan(text, cursor);
    if (Option.isNone(found)) {
      return spans;
    }
    spans.push(found.value.span);
    cursor = found.value.next;
  }
  return spans;
};

const hashFilesInExpression = (expression: string, located: Located): readonly Located[] => {
  const tokens = tokenizeExpression(expression);
  return pipe(
    tokens,
    Arr.flatMap((token, index) => {
      if (token.kind !== "ident" || !isHashFilesCall(tokens, index)) {
        return [];
      }
      return pipe(
        directStringArgsOf(tokens, index + STEP + STEP),
        Arr.map((text): Located => ({ text, line: located.line, column: located.column })),
      );
    }),
  );
};

const hashFileQuotedIn = (located: Located): readonly Located[] =>
  pipe(
    expressionSpansIn(located.text),
    Arr.flatMap((expression) => hashFilesInExpression(expression, located)),
  );

/** @hime5 msch.workflow-references.action-definitions */
export const ACTION_DEFINITIONS: readonly string[] = pipe(
  YAML_EXTENSIONS,
  Arr.map((extension) => `action${extension}`),
);

/** @hime5 msch.workflow-references.reference-kind */
export type ReferenceKind = "glob" | "file" | "script" | "directory" | "action";

/** @hime5 msch.workflow-references.workflow-reference */
export interface WorkflowReference extends Located {
  readonly kind: ReferenceKind;
  readonly field: string;
  readonly path: string;
}

/** @hime5 msch.workflow-references.entry */
type Entry = readonly [string, YamlNode];

const isLiteralPath = (path: string): boolean =>
  Str.isNonEmpty(path) &&
  !includesAny(UNRESOLVED_MARKERS)(path) &&
  !startsWithAny(ABSOLUTE_MARKERS)(path);

const withoutLocal = (path: string): string => {
  if (Str.startsWith(LOCAL)(path)) {
    return Str.slice(LOCAL.length)(path);
  }
  return path;
};

const joinPath = (base: string, path: string): string => {
  const relative = withoutLocal(Str.trim(path));
  if (base === ROOT) {
    return relative;
  }
  return `${base}${SEPARATOR}${relative}`;
};

const reference =
  (kind: ReferenceKind, field: string, base = ROOT) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] => {
    const path = Str.trim(text);
    if (!isLiteralPath(path) || !isLiteralPath(base)) {
      return [];
    }
    return [{ kind, field, path: joinPath(base, path), text, line, column }];
  };

const isPositive = ({ text }: Located): boolean => !Str.startsWith(NEGATION)(Str.trim(text));

const globsIn = (field: string, node: Option.Option<YamlNode>): readonly WorkflowReference[] =>
  pipe(
    itemsOf(node),
    Arr.flatMap((item) => pipe(item, Option.some, stringOf, Option.toArray)),
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", field)),
  );

const filtersOf = ([event, filters]: Entry): readonly WorkflowReference[] =>
  pipe(
    FILTER_KEYS,
    Arr.flatMap((key) => globsIn(`on.${event}.${key}`, pipe(filters, Option.some, childOf(key)))),
  );

const workingDirectoryOf = (owner: Option.Option<YamlNode>): Option.Option<Located> =>
  pipe(owner, descend("defaults", "run", "working-directory"), stringOf);

const directoryOf = (found: Option.Option<Located>, base: string): string =>
  pipe(
    found,
    Option.map(({ text }) => joinPath(ROOT, text)),
    Option.getOrElse(() => base),
  );

const located =
  (kind: ReferenceKind, field: string, base = ROOT) =>
  (found: Option.Option<Located>): readonly WorkflowReference[] =>
    pipe(found, Option.toArray, Arr.flatMap(reference(kind, field, base)));

const fromRoot = (uses: Located): Located => {
  if (!Str.startsWith(SELF_REPOSITORY)(uses.text)) {
    return uses;
  }
  return { ...uses, text: `${LOCAL}${Str.slice(SELF_REPOSITORY.length)(uses.text)}` };
};

const isLocal = ({ text }: Located): boolean => Str.startsWith(LOCAL)(text);

const usesOf = (node: YamlNode): Option.Option<Located> =>
  pipe(node, Option.some, childOf("uses"), stringOf);

const scriptsIn =
  (field: string, base: string) =>
  ({ text, line, column }: Located): readonly WorkflowReference[] =>
    pipe(
      scriptTokensIn(text),
      Arr.flatMap((token) => pipe({ text: token, line, column }, reference("script", field, base))),
    );

const isFileInput = ([key]: Entry): boolean =>
  Str.endsWith(FILE_INPUT_SUFFIX)(key) || key === DEPENDENCY_PATH_INPUT;

const linesOf = ({ text, line, column }: Located): readonly Located[] =>
  pipe(
    Str.split(text, LINE),
    Arr.map((each) => ({ text: each, line, column })),
  );

const fileInputOf =
  (field: string) =>
  ([key, value]: Entry): readonly WorkflowReference[] =>
    pipe(
      value,
      Option.some,
      stringOf,
      Option.toArray,
      Arr.flatMap(linesOf),
      Arr.flatMap(reference("glob", `${field}.with.${key}`)),
    );

const fileInputsIn = (field: string, step: YamlNode): readonly WorkflowReference[] =>
  pipe(
    step,
    Option.some,
    childOf("with"),
    entriesOf,
    Arr.filter(isFileInput),
    Arr.flatMap(fileInputOf(field)),
  );

const scriptReferencesOf = (
  field: string,
  directory: string,
  step: YamlNode,
): readonly WorkflowReference[] =>
  pipe(
    step,
    Option.some,
    childOf("run"),
    stringOf,
    Option.toArray,
    Arr.flatMap(scriptsIn(`${field}.run`, directory)),
  );

const stepReferences =
  (job: string, base: string) =>
  (step: YamlNode, index: number): readonly WorkflowReference[] => {
    const field = `jobs.${job}.steps[${index}]`;
    const own = pipe(step, Option.some, childOf("working-directory"), stringOf);
    const directory = directoryOf(own, base);
    return [
      ...pipe(
        usesOf(step),
        Option.map(fromRoot),
        Option.filter(isLocal),
        located("action", `${field}.uses`),
      ),
      ...pipe(own, located("directory", `${field}.working-directory`)),
      ...scriptReferencesOf(field, directory, step),
      ...fileInputsIn(field, step),
    ];
  };

const jobReferences =
  (base: string) =>
  ([job, node]: Entry): readonly WorkflowReference[] => {
    const own = pipe(node, Option.some, workingDirectoryOf);
    const steps = pipe(node, Option.some, childOf("steps"), itemsOf);
    const directory = directoryOf(own, base);
    return [
      ...pipe(usesOf(node), Option.filter(isLocal), located("file", `jobs.${job}.uses`)),
      ...pipe(own, located("directory", `jobs.${job}.defaults.run.working-directory`)),
      ...pipe(steps, Arr.flatMap(stepReferences(job, directory))),
    ];
  };

const hashFilesIn = (root: YamlNode): readonly WorkflowReference[] =>
  pipe(
    scalarsIn(root),
    Arr.flatMap(hashFileQuotedIn),
    Arr.filter(isPositive),
    Arr.flatMap(reference("glob", "hashFiles")),
  );

const jobsOf = (root: YamlNode): readonly Entry[] =>
  pipe(root, Option.some, childOf("jobs"), entriesOf);

/** @internal */
export const workflowReferences = (root: YamlNode): readonly WorkflowReference[] => {
  const workflowDefault = pipe(root, Option.some, workingDirectoryOf);
  const base = directoryOf(workflowDefault, ROOT);
  return [
    ...pipe(root, Option.some, childOf("on"), entriesOf, Arr.flatMap(filtersOf)),
    ...pipe(workflowDefault, located("directory", "defaults.run.working-directory")),
    ...pipe(jobsOf(root), Arr.flatMap(jobReferences(base))),
    ...hashFilesIn(root),
  ];
};

const outputPathsOf = (step: YamlNode): readonly string[] =>
  pipe(
    step,
    Option.some,
    descend("with", "path"),
    stringOf,
    Option.toArray,
    Arr.flatMap(linesOf),
    Arr.map(({ text }) => joinPath(ROOT, text)),
    Arr.filter(isLiteralPath),
  );

/** @internal */
export const producedPaths = (root: YamlNode): readonly string[] =>
  pipe(
    jobsOf(root),
    Arr.flatMap(([, job]) => pipe(job, Option.some, childOf("steps"), itemsOf)),
    Arr.flatMap(outputPathsOf),
  );
