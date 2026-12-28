import { SHELL_INTERPRETERS } from "@r_masseater/msch-vocabulary";
import { isEnvValuedOption, isShellCommandFlag } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { forEachChild, parse as parseShell } from "unbash";
import type { Command, SyntaxNode, Word, WordPart } from "unbash";
import { isMap, isPair, isScalar, isSeq, parseDocument } from "yaml";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.missing-hooks.rule */
const RULE: RuleName = "missing-hook";

/** @hime5 msch.missing-hooks.settings-file */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.missing-hooks.plugin-hooks-file */
const PLUGIN_HOOKS_FILE = "hooks/hooks.json";

/** @hime5 msch.missing-hooks.plugin-hooks-suffix */
const PLUGIN_HOOKS_SUFFIX = `/${PLUGIN_HOOKS_FILE}`;

/** @hime5 msch.missing-hooks.project-variable */
const PROJECT_VARIABLE = "CLAUDE_PROJECT_DIR";

/** @hime5 msch.missing-hooks.plugin-variable */
const PLUGIN_VARIABLE = "CLAUDE_PLUGIN_ROOT";

/** @hime5 msch.missing-hooks.optional-prefix */
const OPTIONAL_PREFIX = "--env-file-if-exists=";

/** @hime5 msch.missing-hooks.plugin-root */
const PLUGIN_ROOT = "..";

/** @hime5 msch.missing-hooks.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.missing-hooks.hook-file */
interface HookFile {
  readonly root: string;
  readonly file: string;
  readonly base: string;
  readonly variable: string;
}

/** @hime5 msch.missing-hooks.reference */
interface Reference {
  readonly path: string;
  readonly index: number;
}

/** @hime5 msch.missing-hooks.word-segment */
type Segment =
  | { readonly kind: "target" }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "dynamic" };

/** @hime5 msch.missing-hooks.start */
const START = 0;

/** @hime5 msch.missing-hooks.next */
const NEXT = 1;

/** @hime5 msch.missing-hooks.path-separator */
const PATH_SEPARATOR = "/";

const parseShellSafely = Option.liftThrowable(parseShell);

const isPluginHooksFile = (name: string): boolean =>
  name === PLUGIN_HOOKS_FILE || Str.endsWith(PLUGIN_HOOKS_SUFFIX)(name);

const isTargetVariable = (variable: string, part: WordPart): boolean => {
  if (part.type === "ParameterExpansion") {
    return part.parameter === variable;
  }
  if (part.type === "SimpleExpansion") {
    return part.text === `$${variable}`;
  }
  return false;
};

const flattenParts = (variable: string, parts: readonly WordPart[]): readonly Segment[] =>
  pipe(
    parts,
    Arr.flatMap((part): readonly Segment[] => {
      if (part.type === "DoubleQuoted" || part.type === "LocaleString") {
        return flattenParts(variable, part.parts);
      }
      if (part.type === "ParameterExpansion" || part.type === "SimpleExpansion") {
        if (isTargetVariable(variable, part)) {
          return [{ kind: "target" }];
        }
        return [{ kind: "dynamic" }];
      }
      if (part.type === "Literal" || part.type === "SingleQuoted" || part.type === "AnsiCQuoted") {
        return [{ kind: "text", text: part.value }];
      }
      return [{ kind: "dynamic" }];
    }),
  );

const literalSuffixAt = (
  segments: readonly Segment[],
  cursor: number,
  suffix: string,
): Option.Option<string> => {
  const segment = Arr.get(segments, cursor);
  if (Option.isNone(segment) || segment.value.kind === "target") {
    return Option.some(suffix);
  }
  if (segment.value.kind === "dynamic") {
    return Option.none();
  }
  return literalSuffixAt(segments, cursor + NEXT, `${suffix}${segment.value.text}`);
};

const trailingLiteralPath = (
  segments: readonly Segment[],
  afterIndex: number,
): Option.Option<string> =>
  pipe(
    literalSuffixAt(segments, afterIndex, ""),
    Option.filter(Str.startsWith(PATH_SEPARATOR)),
    Option.map(Str.slice(PATH_SEPARATOR.length)),
    Option.filter(Str.isNonEmpty),
  );

const pathsFromWord = (variable: string, word: Word): readonly string[] => {
  const parts = Option.fromUndefinedOr(word.parts);
  if (Str.startsWith(OPTIONAL_PREFIX)(word.value) || Option.isNone(parts)) {
    return [];
  }
  const segments = flattenParts(variable, parts.value);
  return pipe(
    segments,
    Arr.flatMap((segment, index) => {
      if (segment.kind === "target") {
        return Option.toArray(trailingLiteralPath(segments, index + NEXT));
      }
      return [];
    }),
  );
};

/** @hime5 msch.missing-hooks.escaped-double-quote-chars */
const ESCAPED_DOUBLE_QUOTE_CHARS = new Set(['"', "\\", "$", "`"]);

const unescapeStep = (
  inner: string,
  cursor: number,
): { readonly emitted: string; readonly next: number } => {
  const ch = inner[cursor] ?? "";
  const after = inner[cursor + NEXT];
  if (ch === "\\" && after === "\n") {
    return { emitted: "", next: cursor + NEXT + NEXT };
  }
  if (
    ch === "\\" &&
    Option.exists(Option.fromUndefinedOr(after), (char) => ESCAPED_DOUBLE_QUOTE_CHARS.has(char))
  ) {
    return { emitted: after ?? "", next: cursor + NEXT + NEXT };
  }
  return { emitted: ch, next: cursor + NEXT };
};

const unescapeDoubleQuoted = (inner: string): string => {
  let out = "";
  let cursor = START;
  while (cursor < inner.length) {
    const step = unescapeStep(inner, cursor);
    out = `${out}${step.emitted}`;
    cursor = step.next;
  }
  return out;
};

const unwrapSinglePart = (part: WordPart, fallback: string): string => {
  if (part.type === "SingleQuoted" || part.type === "Literal") {
    return part.value;
  }
  if (part.type === "DoubleQuoted" && part.text.length >= NEXT + NEXT) {
    return unescapeDoubleQuoted(Str.slice(NEXT, part.text.length - NEXT)(part.text));
  }
  return fallback;
};

const unwrapScriptWord = (word: Word): string => {
  const parts = word.parts ?? [];
  const only = Arr.head(parts);
  if (parts.length === NEXT && Option.isSome(only)) {
    return unwrapSinglePart(only.value, word.value);
  }
  return word.value;
};

const isFlagWord = (arg: Command["args"][number] | undefined): boolean =>
  Option.exists(
    Option.fromUndefinedOr(arg),
    (node) => node.type === "Word" && isShellCommandFlag(node.value),
  );

const asWord = (arg: Command["args"][number] | undefined): Option.Option<Word> =>
  Option.filter(Option.fromUndefinedOr(arg), (node): node is Word => node.type === "Word");

const isEnvAssignment = (value: string): boolean => Str.includes("=")(value);

const nextEnvIndex = (args: Command["args"], index: number): number => {
  const word = asWord(args[index]);
  if (Option.isSome(word) && isEnvValuedOption(word.value.value)) {
    return index + NEXT + NEXT;
  }
  return index + NEXT;
};

const firstEnvCommand = (
  args: Command["args"],
): Option.Option<{ readonly name: Word; readonly args: Command["args"] }> => {
  let index = START;
  let afterDoubleDash = false;
  while (index < args.length) {
    const word = asWord(args[index]);
    if (Option.isSome(word) && !afterDoubleDash && word.value.value === "--") {
      afterDoubleDash = true;
      index += NEXT;
    } else if (
      Option.isSome(word) &&
      (afterDoubleDash ||
        (!Str.startsWith("-")(word.value.value) && !isEnvAssignment(word.value.value)))
    ) {
      return Option.some({ name: word.value, args: Arr.drop(args, index + NEXT) });
    } else {
      index = nextEnvIndex(args, index);
    }
  }
  return Option.none();
};

const unwrapEnvTarget = (
  command: Command,
): Option.Option<{ readonly name: Word; readonly args: Command["args"] }> => {
  const name = Option.fromUndefinedOr(command.name);
  if (Option.isNone(name)) {
    return Option.none();
  }
  if (baseName(name.value.value) !== "env") {
    return Option.some({ name: name.value, args: command.args });
  }
  return firstEnvCommand(command.args);
};

const scriptArgAfterFlag = (args: Command["args"], flagIndex: number): Option.Option<Word> => {
  const candidate = asWord(args[flagIndex + NEXT]);
  if (Option.exists(candidate, ({ value }) => value === "--")) {
    return asWord(args[flagIndex + NEXT + NEXT]);
  }
  return candidate;
};

const delegatedScriptOf = (
  command: Command,
): Option.Option<{ readonly word: Word; readonly script: string }> => {
  const target = unwrapEnvTarget(command);
  if (
    Option.isNone(target) ||
    !Arr.contains(SHELL_INTERPRETERS, baseName(target.value.name.value))
  ) {
    return Option.none();
  }
  const { args } = target.value;
  for (let index = START; index + NEXT < args.length; index += NEXT) {
    if (isFlagWord(args[index])) {
      const next = scriptArgAfterFlag(args, index);
      if (Option.isSome(next)) {
        return Option.some({ word: next.value, script: unwrapScriptWord(next.value) });
      }
    }
  }
  return Option.none();
};

/** @hime5 msch.missing-hooks.scan-context */
interface ScanContext {
  readonly variable: string;
  readonly index: number;
  readonly seen: ReadonlySet<string>;
}

const walkHookAst = (
  root: SyntaxNode,
  context: ScanContext,
  onDelegated: (script: string) => readonly Reference[],
): readonly Reference[] => {
  const delegated = new WeakSet<Word>();
  const found: Reference[] = [];
  const walk = (node: SyntaxNode): void => {
    if (node.type === "Command") {
      const inner = delegatedScriptOf(node);
      if (Option.isSome(inner)) {
        delegated.add(inner.value.word);
        found.push(...onDelegated(inner.value.script));
      }
    }
    if (node.type === "Word" && !delegated.has(node)) {
      found.push(
        ...pipe(
          pathsFromWord(context.variable, node),
          Arr.map((path): Reference => ({ path, index: context.index })),
        ),
      );
    }
    forEachChild(node, walk);
  };
  walk(root);
  return found;
};

const scanReferences = (text: string, context: ScanContext): readonly Reference[] => {
  if (context.seen.has(text)) {
    return [];
  }
  const parsed = parseShellSafely(text);
  if (Option.isNone(parsed)) {
    return [];
  }
  const nextContext = { ...context, seen: new Set([...context.seen, text]) };
  return walkHookAst(parsed.value, nextContext, (script) => scanReferences(script, nextContext));
};

const referencesInText = (variable: string, text: string, index: number): readonly Reference[] =>
  scanReferences(text, { variable, index, seen: new Set() });

const scalarReference = (node: unknown): Option.Option<Reference> => {
  if (!isScalar(node) || !Str.isString(node.value)) {
    return Option.none();
  }
  const index = Option.getOrElse(
    pipe(Option.fromNullishOr(node.range), Option.flatMap(Arr.head)),
    () => START,
  );
  return Option.some({ path: node.value, index });
};

const keyNameOf = (node: unknown): string => {
  if (isScalar(node) && Str.isString(node.value)) {
    return node.value;
  }
  return "";
};

const commandScalarsIn = (node: unknown): readonly Reference[] => {
  if (isPair(node)) {
    const key = keyNameOf(node.key);
    if (key === "command") {
      return Option.toArray(scalarReference(node.value));
    }
    if (key === "args" && isSeq(node.value)) {
      return pipe(node.value.items, Arr.map(scalarReference), Arr.getSomes);
    }
    return commandScalarsIn(node.value);
  }
  if (isMap(node) || isSeq(node)) {
    return pipe(node.items, Arr.flatMap(commandScalarsIn));
  }
  return [];
};

const referencesIn = (variable: string, source: string): readonly Reference[] => {
  const hooks = parseDocument(source).get("hooks", true);
  return pipe(
    commandScalarsIn(hooks),
    Arr.flatMap(({ path, index }) => referencesInText(variable, path, index)),
  );
};

const problemsIn = Effect.fn(function* problemsIn({ root, file, base, variable }: HookFile) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const source = text.value;
  const absent = yield* Effect.filter(referencesIn(variable, source), ({ path }) =>
    files.exists(files.join(base, path)).pipe(Effect.map((exists) => !exists)),
  );
  const targetOf = ({ path }: Reference): string => files.join(base, path);
  const built = yield* files.ignoredPaths(root, pipe(absent, Arr.map(targetOf)));
  const missing = pipe(
    absent,
    Arr.filter((reference) => !Arr.contains(built, targetOf(reference))),
  );
  return pipe(
    missing,
    Arr.map(({ path, index }): Problem => ({
      file,
      ...positionOf(source)(index),
      rule: RULE,
      message: `runs ${path}, which does not exist. The hook fails every time it fires. Point it at a file that exists or remove the hook.`,
    })),
  );
});

/** @internal */
export const checkMissingHooks = Effect.fn(function* checkMissingHooks(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const hookFiles = pipe(
    listed,
    Arr.flatMap((name): readonly HookFile[] => {
      const file = files.join(root, name);
      if (name === SETTINGS_FILE) {
        return [{ root, file, base: root, variable: PROJECT_VARIABLE }];
      }
      if (isPluginHooksFile(name)) {
        return [
          {
            root,
            file,
            base: files.join(files.dirname(file), PLUGIN_ROOT),
            variable: PLUGIN_VARIABLE,
          },
        ];
      }
      return [];
    }),
  );
  const found = yield* Effect.forEach(hookFiles, problemsIn, { concurrency: READ_CONCURRENCY });
  return Arr.flatten(found);
});
