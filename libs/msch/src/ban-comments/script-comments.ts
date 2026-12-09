import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { parse } from "rolldown/utils";
import type { ParseResult } from "rolldown/utils";

import { placedStatements, placesBelow } from "./declaration-places.ts";
import { unreadable } from "./found-comment.ts";
import type { Found, FoundComment } from "./found-comment.ts";

/**
 * @hime5 msch.script-comments.language-by-script
 * @hime5-distinct Rolldown parse lang modes (jsx/ts/tsx) are distinct from JS/TS source file extensions
 */
export const SCRIPT_LANGUAGE = {
  javascript: "jsx",
  typescript: "ts",
  tsx: "tsx",
} as const;

export type Script = keyof typeof SCRIPT_LANGUAGE;

export const isScript = (reader: string): reader is Script => reader in SCRIPT_LANGUAGE;

const found =
  (source: string) =>
  ({ program, comments }: ParseResult): readonly FoundComment[] => {
    const below = placesBelow(placedStatements(program), source);
    const hashbang = pipe(
      Option.fromNullishOr(program.hashbang),
      Option.map(({ start, end, value }): FoundComment => ({
        index: start,
        text: Str.slice(start, end)(source),
        body: value,
        places: [],
        path: [],
        hashbang: true,
      })),
      Option.toArray,
    );
    const written = pipe(
      comments,
      Arr.map(({ start, end, value }): FoundComment => ({
        index: start,
        text: Str.slice(start, end)(source),
        body: value,
        places: below(end),
        path: [],
        hashbang: false,
      })),
    );
    return [...hashbang, ...written];
  };

export const scriptComments =
  (script: Script) =>
  (source: string): Found => {
    const lang = SCRIPT_LANGUAGE[script];
    return Effect.tryPromise({
      try: () => parse(`source.${lang}`, source, { lang }),
      catch: unreadable(script),
    }).pipe(Effect.map(found(source)));
  };
