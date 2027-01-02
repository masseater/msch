import { SHELL_INTERPRETERS } from "@r_masseater/msch-vocabulary";
import {
  heredocBodiesOfNode,
  parseNormalizedShellSafely,
  shellCommandArgIndex,
  unwrapWrapperWords,
} from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { forEachChild } from "unbash";
import type { Command, SyntaxNode, Word, WordPart } from "unbash";
import { isScalar, isSeq, parseDocument } from "yaml";

import { collectYaml, expandedMapPairs, yamlResolver } from "#/yaml-tree/index.ts";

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

/** @hime5 msch.missing-hooks.step */
const STEP = 1;

/** @hime5 msch.missing-hooks.head */
const HEAD = 1;

/** @hime5 msch.missing-hooks.path-separator */
const PATH_SEPARATOR = "/";

const isPluginHooksFile = (name: string): boolean =>
  name === PLUGIN_HOOKS_FILE || Str.endsWith(PLUGIN_HOOKS_SUFFIX)(name);

/** @hime5 msch.missing-hooks.target-mark */
const TARGET_MARK = "\uE000";

/** @hime5 msch.missing-hooks.dynamic-mark */
const DYNAMIC_MARK = "\uE001";

const splitOnMarker = (text: string, marker: string, marked: Segment): readonly Segment[] => {
  const chunks = Str.split(text, marker);
  return pipe(
    chunks,
    Arr.flatMap((chunk, index): readonly Segment[] => {
      const piece: readonly Segment[] = Option.match(Option.liftPredicate(chunk, Str.isNonEmpty), {
        onNone: (): readonly Segment[] => [],
        onSome: (value): readonly Segment[] => [{ kind: "text", text: value }],
      });
      if (index > START) {
        return [marked, ...piece];
      }
      return piece;
    }),
  );
};

const splitMarkedText = (text: string): readonly Segment[] => {
  if (!Str.includes(TARGET_MARK)(text) && !Str.includes(DYNAMIC_MARK)(text)) {
    return [{ kind: "text", text }];
  }
  return pipe(
    splitOnMarker(text, TARGET_MARK, { kind: "target" }),
    Arr.flatMap((segment): readonly Segment[] => {
      if (segment.kind === "text") {
        return splitOnMarker(segment.text, DYNAMIC_MARK, { kind: "dynamic" });
      }
      return [segment];
    }),
  );
};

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
        return splitMarkedText(part.value);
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
  return literalSuffixAt(segments, cursor + STEP, `${suffix}${segment.value.text}`);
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
  if (Str.startsWith(OPTIONAL_PREFIX)(word.value)) {
    return [];
  }
  const segments = Option.match(Option.fromUndefinedOr(word.parts), {
    onNone: () => splitMarkedText(word.value),
    onSome: (parts) => flattenParts(variable, parts),
  });
  return pipe(
    segments,
    Arr.flatMap((segment, index) => {
      if (segment.kind === "target") {
        return Option.toArray(trailingLiteralPath(segments, index + STEP));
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
  const after = inner[cursor + STEP];
  if (ch === "\\" && after === "\n") {
    return { emitted: "", next: cursor + STEP + STEP };
  }
  if (
    ch === "\\" &&
    Option.exists(Option.fromUndefinedOr(after), (char) => ESCAPED_DOUBLE_QUOTE_CHARS.has(char))
  ) {
    return { emitted: after ?? "", next: cursor + STEP + STEP };
  }
  return { emitted: ch, next: cursor + STEP };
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

const unwrapDoubleQuotedChild = (child: WordPart, variable: string): string => {
  if (child.type === "Literal") {
    return unescapeDoubleQuoted(child.text);
  }
  if (child.type === "ParameterExpansion" || child.type === "SimpleExpansion") {
    if (isTargetVariable(variable, child)) {
      return TARGET_MARK;
    }
    return DYNAMIC_MARK;
  }
  return DYNAMIC_MARK;
};

const unwrapSinglePart = (part: WordPart, variable: string): string => {
  if (part.type === "SingleQuoted" || part.type === "Literal" || part.type === "AnsiCQuoted") {
    return part.value;
  }
  if (part.type === "DoubleQuoted" || part.type === "LocaleString") {
    return pipe(
      part.parts,
      Arr.map((child) => unwrapDoubleQuotedChild(child, variable)),
      Arr.join(""),
    );
  }
  if (part.type === "ParameterExpansion" || part.type === "SimpleExpansion") {
    if (isTargetVariable(variable, part)) {
      return TARGET_MARK;
    }
    return DYNAMIC_MARK;
  }
  return part.text;
};

const unwrapScriptWord = (word: Word, variable: string): string => {
  const parts = word.parts ?? [];
  if (Arr.isReadonlyArrayEmpty(parts)) {
    return word.value;
  }
  return pipe(
    parts,
    Arr.map((part) => unwrapSinglePart(part, variable)),
    Arr.join(""),
  );
};

const asWord = (arg: Command["args"][number] | undefined): Option.Option<Word> =>
  Option.filter(Option.fromUndefinedOr(arg), (node): node is Word => node.type === "Word");

const commandWordsOf = (command: Command): readonly Word[] => [
  ...Option.toArray(Option.fromUndefinedOr(command.name)),
  ...pipe(command.args, Arr.map(asWord), Arr.getSomes),
];

const wordTextAt = (part: Word): string => part.value;

/** @hime5 msch.missing-hooks.delegated-script */
type DelegatedScript =
  | { readonly kind: "split"; readonly script: string; readonly words: readonly Word[] }
  | { readonly kind: "eval"; readonly words: readonly Word[]; readonly script: string }
  | { readonly kind: "shell"; readonly word: Word; readonly script: string };

const dropLeadingEndOfOptions = (args: readonly Word[]): readonly Word[] => {
  if (Option.exists(Arr.head(args), (word) => word.value === "--")) {
    return Arr.drop(args, HEAD);
  }
  return args;
};

const delegatedFromEval = (
  args: readonly Word[],
  variable: string,
): Option.Option<DelegatedScript> => {
  const words = dropLeadingEndOfOptions(args);
  const script = pipe(
    words,
    Arr.map((word) => unwrapScriptWord(word, variable)),
    Arr.join(" "),
  );
  return Option.map(Option.liftPredicate(script, Str.isNonEmpty), (text): DelegatedScript => ({
    kind: "eval",
    words,
    script: text,
  }));
};

const delegatedFromShell = (
  name: Word,
  args: readonly Word[],
  variable: string,
): Option.Option<DelegatedScript> => {
  const program = baseName(name.value);
  if (program === "eval") {
    return delegatedFromEval(args, variable);
  }
  if (!Arr.contains(SHELL_INTERPRETERS, program)) {
    return Option.none();
  }
  const argTexts = pipe(args, Arr.map(wordTextAt));
  return pipe(
    shellCommandArgIndex(argTexts),
    Option.flatMap((index) => Arr.get(args, index)),
    Option.map((word): DelegatedScript => ({
      kind: "shell",
      word,
      script: unwrapScriptWord(word, variable),
    })),
  );
};

const delegatedScriptOf = (command: Command, variable: string): Option.Option<DelegatedScript> => {
  const words = commandWordsOf(command);
  const { split, offset } = unwrapWrapperWords(pipe(words, Arr.map(wordTextAt)));
  if (Option.isSome(split)) {
    return Option.some({
      kind: "split",
      script: split.value.text,
      words: Option.toArray(Arr.get(words, split.value.argIndex)),
    });
  }
  const unwrapped = Arr.drop(words, offset);
  const head = Arr.head(unwrapped);
  if (Option.isNone(head)) {
    return Option.none();
  }
  return delegatedFromShell(head.value, Arr.drop(unwrapped, HEAD), variable);
};

/** @hime5 msch.missing-hooks.scan-context */
interface ScanContext {
  readonly variable: string;
  readonly index: number;
  readonly seen: ReadonlySet<string>;
}

const delegatedWordsOf = (script: DelegatedScript): readonly Word[] => {
  if (script.kind === "shell") {
    return [script.word];
  }
  return script.words;
};

const walkHookAst = (
  root: SyntaxNode,
  context: ScanContext,
  onDelegated: (script: string) => readonly Reference[],
): readonly Reference[] => {
  const delegated = new WeakSet<Word>();
  const found: Reference[] = [];
  const walk = (node: SyntaxNode): void => {
    found.push(
      ...pipe(
        heredocBodiesOfNode(node),
        Arr.flatMap(({ text }) => onDelegated(text)),
      ),
    );
    if (node.type === "Command") {
      const inner = delegatedScriptOf(node, context.variable);
      if (Option.isSome(inner)) {
        for (const word of delegatedWordsOf(inner.value)) {
          delegated.add(word);
        }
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
  const parsed = parseNormalizedShellSafely(text);
  if (Option.isNone(parsed)) {
    return [];
  }
  const nextContext = { ...context, seen: new Set([...context.seen, text]) };
  return walkHookAst(parsed.value.script, nextContext, (script) =>
    scanReferences(script, nextContext),
  );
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

const commandScalarsIn = (
  resolve: ReturnType<typeof yamlResolver>,
  rawNode: unknown,
): readonly Reference[] =>
  collectYaml(resolve, rawNode, (pair, recurse) => {
    const key = keyNameOf(resolve(pair.key));
    const value = resolve(pair.value);
    if (key === "command") {
      return Option.toArray(scalarReference(value));
    }
    if (key === "args" && isSeq(value)) {
      return pipe(
        value.items,
        Arr.map((item) => scalarReference(resolve(item))),
        Arr.getSomes,
      );
    }
    return recurse(value);
  });

const hooksNodeOf = (
  document: ReturnType<typeof parseDocument>,
  resolve: ReturnType<typeof yamlResolver>,
): unknown =>
  pipe(
    expandedMapPairs(resolve, document.contents),
    Arr.findFirst((pair) => keyNameOf(resolve(pair.key)) === "hooks"),
    Option.map((pair) => pair.value),
    Option.getOrNull,
  );

const uniqueReferences = (references: readonly Reference[]): readonly Reference[] => {
  const seen = new Set<string>();
  return pipe(
    references,
    Arr.filter((reference) => {
      const key = `${String(reference.index)}\0${reference.path}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    }),
  );
};

const referencesIn = (variable: string, source: string): readonly Reference[] => {
  const document = parseDocument(source, { merge: true });
  const resolve = yamlResolver(document);
  const hooks = hooksNodeOf(document, resolve);
  return uniqueReferences(
    pipe(
      commandScalarsIn(resolve, hooks),
      Arr.flatMap((scalar) => referencesInText(variable, scalar.path, scalar.index)),
    ),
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
