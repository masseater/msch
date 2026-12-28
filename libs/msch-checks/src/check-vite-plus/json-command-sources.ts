import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isPair, isScalar, isSeq, parseDocument } from "yaml";
import type { Range } from "yaml";

import { scalarText, shellStatements } from "#/literal-strings/index.ts";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandSource } from "./command-kinds.ts";

/** @hime5 msch.json-command-sources.command-key */
const COMMAND_KEY = "command";

/** @hime5 msch.json-command-sources.arguments-key */
const ARGUMENTS_KEY = "args";

/** @hime5 msch.json-command-sources.scripts-key */
const SCRIPTS_KEY = "scripts";

/** @hime5 msch.json-command-sources.start */
const START = 0;

/** @hime5 msch.json-command-sources.whitespace */
const WHITESPACE = new Set([" ", "\t", "\r", "\n"]);

const rangeStart = (range: Readonly<Range> | null | undefined, fallback = START): number =>
  pipe(
    Option.fromNullishOr(range),
    Option.flatMap(Arr.head),
    Option.getOrElse(() => fallback),
  );

const keyOffsetOf = (key: unknown, fallback = START): number => {
  if (isScalar(key)) {
    return rangeStart(key.range, fallback);
  }
  return fallback;
};

const scalarString = (node: unknown): Option.Option<string> =>
  pipe(
    scalarText(node),
    Option.map(({ text }) => text),
  );

const shellQuoteIfNeeded = (arg: string): string => {
  if (Arr.some(Arr.fromIterable(arg), (ch) => WHITESPACE.has(ch))) {
    return `'${Str.replaceAll("'", String.raw`'\''`)(arg)}'`;
  }
  return arg;
};

const pairNamed = (
  items: readonly unknown[],
  name: string,
): Option.Option<{ readonly key: unknown; readonly value: unknown }> =>
  Arr.findFirst(
    items,
    (item): item is { readonly key: unknown; readonly value: unknown } =>
      isPair(item) && Option.contains(scalarString(item.key), name),
  );

const argsOf = (items: readonly unknown[]): readonly string[] =>
  pipe(
    pairNamed(items, ARGUMENTS_KEY),
    Option.map((pair) => pair.value),
    Option.filter(isSeq),
    Option.map((seq) => pipe(seq.items, Arr.map(scalarString), Arr.getSomes)),
    Option.getOrElse((): readonly string[] => []),
  );

/** @hime5 msch.json-command-sources.located-command */
interface LocatedCommand {
  readonly text: string;
  readonly index: number;
}

const commandWordsOf = (node: unknown): Option.Option<readonly string[]> => {
  const scalar = scalarString(node);
  if (Option.isSome(scalar)) {
    return Option.some([scalar.value]);
  }
  if (isSeq(node)) {
    const words = pipe(node.items, Arr.map(scalarString), Arr.getSomes);
    return Option.liftPredicate(words, Arr.isReadonlyArrayNonEmpty);
  }
  return Option.none();
};

const commandInMap = (items: readonly unknown[]): Option.Option<LocatedCommand> =>
  pipe(
    pairNamed(items, COMMAND_KEY),
    Option.flatMap((pair) =>
      pipe(
        commandWordsOf(pair.value),
        Option.map((commandWords) => {
          const allWords = [...commandWords, ...argsOf(items)];
          const text = pipe(allWords, Arr.map(shellQuoteIfNeeded), Arr.join(" "));
          const index = keyOffsetOf(pair.value, keyOffsetOf(pair.key));
          return { text, index };
        }),
      ),
    ),
  );

const locatedCommandsIn = (node: unknown): readonly LocatedCommand[] => {
  if (isMap(node)) {
    const own = Option.toArray(commandInMap(node.items));
    const nested = pipe(
      node.items,
      Arr.flatMap((item) => {
        if (isPair(item)) {
          return locatedCommandsIn(item.value);
        }
        return [];
      }),
    );
    return [...own, ...nested];
  }
  if (isSeq(node)) {
    return pipe(node.items, Arr.flatMap(locatedCommandsIn));
  }
  return [];
};

const scriptSourceOf =
  (file: string, source: string) =>
  (item: unknown): readonly CommandSource[] => {
    if (!isPair(item)) {
      return [];
    }
    const name = scalarString(item.key);
    const text = scalarString(item.value);
    const index = keyOffsetOf(item.key);
    return Option.all({ name, text }).pipe(
      Option.map((entry): CommandSource => ({
        kind: COMMAND_KIND.script,
        file,
        position: positionOf(source)(index),
        ...entry,
      })),
      Option.toArray,
    );
  };

export const scriptSources =
  (file: string) =>
  (source: string): readonly CommandSource[] => {
    const { contents } = parseDocument(source);
    if (!isMap(contents)) {
      return [];
    }
    return pipe(
      pairNamed(contents.items, SCRIPTS_KEY),
      Option.map((pair) => pair.value),
      Option.filter(isMap),
      Option.map((scripts) => pipe(scripts.items, Arr.flatMap(scriptSourceOf(file, source)))),
      Option.getOrElse((): readonly CommandSource[] => []),
    );
  };

export const hookSources =
  (file: string, name: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      shellStatements(source),
      Arr.map(({ pos, text }): CommandSource => ({
        kind: COMMAND_KIND.hook,
        file,
        position: positionOf(source)(pos),
        name,
        text,
      })),
    );

export const agentSources =
  (file: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      locatedCommandsIn(parseDocument(source).contents),
      Arr.map(({ text, index }): CommandSource => ({
        kind: COMMAND_KIND.agent,
        file,
        position: positionOf(source)(index),
        name: COMMAND_KEY,
        text,
      })),
    );
