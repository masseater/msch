import { SHELL_CODE_LANGUAGES } from "@r_masseater/msch-vocabulary";
import { gfmDescendants, readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { positionOf, startOffsetOf } from "@r_masseater/msch-workspace/text-position";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";

import { COMMAND_KIND } from "./command-kinds.ts";
import type { CommandSource } from "./command-kinds.ts";

/** @hime5 msch.doc-sources.code-span */
interface CodeSpan {
  readonly text: string;
  readonly start: number;
}

/** @hime5 msch.doc-sources.recorded-span */
interface RecordedSpan {
  readonly kind: "fence" | "inline";
  readonly span: CodeSpan;
}

const bodyStartOf = (source: string, fenceStart: number): number => {
  const rest = Str.slice(fenceStart)(source);
  if (!Str.startsWith("`")(rest) && !Str.startsWith("~")(rest)) {
    return fenceStart;
  }
  return pipe(
    Str.indexOf("\n")(rest),
    Option.match({
      onNone: () => fenceStart,
      onSome: (offset) => fenceStart + offset + "\n".length,
    }),
  );
};

const stringProp = (
  node: Readonly<Record<string, unknown>>,
  key: string,
): Option.Option<string> => {
  const value = node[key];
  if (Predicate.isString(value)) {
    return Option.some(value);
  }
  return Option.none();
};

const isShellLang = (node: Readonly<Record<string, unknown>>): boolean =>
  Option.match(stringProp(node, "lang"), {
    onNone: () => true,
    onSome: (lang) => Arr.contains(SHELL_CODE_LANGUAGES, lang),
  });

const recordSpan = (
  source: string,
  node: Readonly<Record<string, unknown>>,
): Option.Option<RecordedSpan> => {
  const value = stringProp(node, "value");
  if (Option.isNone(value)) {
    return Option.none();
  }
  const offset = startOffsetOf(node);
  if (node["type"] === "code" && isShellLang(node)) {
    return Option.some({
      kind: "fence",
      span: { text: value.value, start: bodyStartOf(source, offset) },
    });
  }
  if (node["type"] === "inlineCode") {
    return Option.some({
      kind: "inline",
      span: { text: value.value, start: offset + "`".length },
    });
  }
  return Option.none();
};

const collectCodeSpans = (source: string): readonly CodeSpan[] => {
  const found = pipe(
    gfmDescendants(readGfm(source)),
    Arr.map((node) => recordSpan(source, node)),
    Arr.getSomes,
  );
  return [
    ...pipe(
      found,
      Arr.filter((item) => item.kind === "fence"),
      Arr.map((item) => item.span),
    ),
    ...pipe(
      found,
      Arr.filter((item) => item.kind === "inline"),
      Arr.map((item) => item.span),
    ),
  ];
};

export const docSources =
  (file: string) =>
  (source: string): readonly CommandSource[] =>
    pipe(
      collectCodeSpans(source),
      Arr.map(({ text, start }): CommandSource => ({
        kind: COMMAND_KIND.doc,
        file,
        position: positionOf(source)(start),
        name: "code",
        text,
      })),
    );
