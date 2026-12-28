import { JSON_EXTENSION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import {
  JSONC_EXTENSION,
  JSX_MODULE_EXTENSIONS,
  SCRIPT_LANGUAGE,
  SHELL_INTERPRETERS,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { launchesIn, parseNormalizedShellSafely } from "@r_masseater/msch-workspace/shell-launches";
import { indexFrom } from "@r_masseater/msch-workspace/text-position";
import { stringsIn } from "@r_masseater/msch-workspace/workspace";
import { Array as Arr, Effect, Option, Schema, String as Str, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "rolldown/utils";
import { forEachChild } from "unbash";
import type { SyntaxNode } from "unbash";
import { isMap, isPair, isScalar, isSeq, parseAllDocuments } from "yaml";

const taggedError = Schema.TaggedError;

class ScriptUnreadable extends taggedError<ScriptUnreadable, { readonly brand: unique symbol }>()(
  "ScriptUnreadable",
  { file: Schema.String },
) {}

/** @hime5 msch.literal-strings.located-text */
interface LocatedText {
  readonly index: number;
  readonly text: string;
}

/** @hime5 msch.literal-strings.script */
interface ScriptTree {
  readonly program: unknown;
  readonly offset: number;
}

/** @hime5 msch.literal-strings.script-extensions */
const ALL_SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set([
  ...SCRIPT_EXTENSIONS,
  ...JSX_MODULE_EXTENSIONS,
]);

/** @hime5 msch.literal-strings.json-extensions */
const JSON_EXTENSIONS: ReadonlySet<string> = new Set([JSON_EXTENSION, JSONC_EXTENSION]);

/** @hime5 msch.literal-strings.shell-extensions */
const SHELL_EXTENSIONS: ReadonlySet<string> = new Set(
  pipe(
    SHELL_INTERPRETERS,
    Arr.map((name) => `.${name}`),
  ),
);

/** @hime5 msch.literal-strings.jsx-marker */
const JSX_MARKER = "x";

/** @hime5 msch.literal-strings.wrap-offset */
const WRAP_OFFSET = 2;

/** @hime5 msch.literal-strings.start */
const START = 0;

const languageOf = (
  name: string,
): typeof SCRIPT_LANGUAGE.typescript | typeof SCRIPT_LANGUAGE.tsx => {
  if (Str.endsWith(JSX_MARKER)(extname(name))) {
    return SCRIPT_LANGUAGE.tsx;
  }
  return SCRIPT_LANGUAGE.typescript;
};

const parsed = (
  name: string,
  source: string,
  offset: number,
): Effect.Effect<Option.Option<ScriptTree>> =>
  Effect.tryPromise({
    try: () => parse(name, source, { lang: languageOf(name) }),
    catch: () => ScriptUnreadable.make({ file: name }),
  }).pipe(
    Effect.map(({ program }) => Option.some<ScriptTree>({ program, offset })),
    Effect.orElseSucceed(() => Option.none<ScriptTree>()),
  );

/** @internal */
export const scriptOf = (
  name: string,
  source: string,
): Effect.Effect<Option.Option<ScriptTree>> => {
  const extension = extname(name);
  if (ALL_SCRIPT_EXTENSIONS.has(extension)) {
    return parsed(name, source, START);
  }
  if (JSON_EXTENSIONS.has(extension)) {
    return parsed(`${name}.ts`, `(\n${source}\n)`, WRAP_OFFSET);
  }
  return Effect.succeedNone;
};

/** @internal */
export const stringsOfScript = ({ program, offset }: ScriptTree): readonly LocatedText[] =>
  pipe(
    stringsIn(program),
    Arr.map(({ text, start }): LocatedText => ({ index: start - offset, text })),
  );

/** @internal */
export const scalarText = (node: unknown): Option.Option<LocatedText> => {
  if (!isScalar(node)) {
    return Option.none();
  }
  const first = pipe(Option.fromNullishOr(node.range), Option.flatMap(Arr.head));
  return Option.all({
    text: Option.liftPredicate(node.value, Str.isString),
    index: first,
  });
};

const scalarStrings = (node: unknown): readonly LocatedText[] => {
  if (isScalar(node)) {
    return Option.toArray(scalarText(node));
  }
  if (isPair(node)) {
    return [...scalarStrings(node.key), ...scalarStrings(node.value)];
  }
  if (isMap(node) || isSeq(node)) {
    return pipe(node.items, Arr.flatMap(scalarStrings));
  }
  return [];
};

/** @hime5 msch.literal-strings.next */
const NEXT = 1;

/** @internal */
export const shellStatements = (
  source: string,
): readonly { readonly pos: number; readonly text: string }[] => {
  const parsedShell = parseNormalizedShellSafely(source);
  if (Option.isNone(parsedShell)) {
    return [];
  }
  const { script, toOriginalOffset } = parsedShell.value;
  const statements = script.commands;
  return pipe(
    statements,
    Arr.map((statement, index) => {
      const start = toOriginalOffset(statement.pos);
      const end = pipe(
        Arr.get(statements, index + NEXT),
        Option.match({
          onNone: () => source.length,
          onSome: (next) => toOriginalOffset(next.pos),
        }),
      );
      return { pos: start, text: Str.slice(start, end)(source) };
    }),
  );
};

const locatedTokensInSlice = (
  basePos: number,
  slice: string,
  tokens: readonly string[],
): readonly LocatedText[] => {
  const found: LocatedText[] = [];
  let cursor = START;
  for (const text of tokens) {
    const forward = indexFrom(slice, text, cursor);
    if (Option.isSome(forward)) {
      found.push({ index: basePos + forward.value, text });
      cursor = forward.value + text.length;
    } else {
      const relative = Option.getOrElse(Str.indexOf(text)(slice), () => START);
      found.push({ index: basePos + relative, text });
    }
  }
  return found;
};

const locatedLaunchTokens = (source: string, base: number): readonly LocatedText[] =>
  pipe(
    shellStatements(source),
    Arr.flatMap(({ pos, text: slice }) => {
      const tokens = pipe(
        launchesIn(slice),
        Arr.flatMap((launch) => [...launch.words, ...launch.redirects]),
        Arr.filter(Str.isNonEmpty),
      );
      return locatedTokensInSlice(base + pos, slice, tokens);
    }),
  );

const walkShellSyntax = (
  root: SyntaxNode,
  mapOffset: (lfOffset: number) => number,
  onHereDoc: (text: string, pos: number) => readonly LocatedText[],
): readonly LocatedText[] => {
  const found: LocatedText[] = [];
  const walk = (node: SyntaxNode): void => {
    if (node.type === "Word") {
      found.push({ index: mapOffset(node.pos), text: node.value });
    }
    if (node.type === "HereDocBody") {
      found.push(...onHereDoc(node.text, mapOffset(node.pos)));
    }
    forEachChild(node, walk);
  };
  walk(root);
  return found;
};

const collectShellWords = (
  source: string,
  base: number,
  seen: ReadonlySet<string>,
): readonly LocatedText[] => {
  if (Str.isEmpty(source) || seen.has(source)) {
    return [];
  }
  const parsedShell = parseNormalizedShellSafely(source);
  if (Option.isNone(parsedShell)) {
    return [];
  }
  const { script, toOriginalOffset } = parsedShell.value;
  const nextSeen = new Set([...seen, source]);
  return [
    ...walkShellSyntax(
      script,
      (lfOffset) => base + toOriginalOffset(lfOffset),
      (text, pos) => collectShellWords(text, pos, nextSeen),
    ),
    ...locatedLaunchTokens(source, base),
  ];
};

const dedupeLocated = (items: readonly LocatedText[]): readonly LocatedText[] => {
  const seen = new Set<string>();
  const kept: LocatedText[] = [];
  for (const item of items) {
    const key = `${String(item.index)}:${item.text}`;
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(item);
    }
  }
  return kept;
};

/** @internal */
export const shellWordsIn = (source: string, base = START): readonly LocatedText[] =>
  dedupeLocated(collectShellWords(source, base, new Set()));

/** @internal */
export const hasStrings = (name: string): boolean => {
  const extension = extname(name);
  return (
    ALL_SCRIPT_EXTENSIONS.has(extension) ||
    JSON_EXTENSIONS.has(extension) ||
    Arr.contains(YAML_EXTENSIONS, extension) ||
    SHELL_EXTENSIONS.has(extension)
  );
};

/** @internal */
export const stringsOf = (name: string, source: string): Effect.Effect<readonly LocatedText[]> => {
  const extension = extname(name);
  if (Arr.contains(YAML_EXTENSIONS, extension)) {
    const documents = Arr.fromIterable(parseAllDocuments(source, { merge: true }));
    return Effect.succeed(
      pipe(
        documents,
        Arr.flatMap((document) => scalarStrings(document.contents)),
      ),
    );
  }
  if (SHELL_EXTENSIONS.has(extension)) {
    return Effect.succeed(shellWordsIn(source));
  }
  return scriptOf(name, source).pipe(
    Effect.map(Option.match({ onNone: () => [], onSome: stringsOfScript })),
  );
};
