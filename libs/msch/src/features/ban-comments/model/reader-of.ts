import { Array as Arr, Option, String as Str, pipe } from "effect";

import { GRAMMAR } from "./comment-readers.ts";
import type { Reader } from "./comment-readers.ts";

/**
 * Prefix of an interpreter line that lets a file without an extension be read.
 * @hime5 msch.reader-of.shebang
 */
const SHEBANG = "#!";

/**
 * Maps file names to the comment syntax used to find comments in them.
 * @hime5 msch.reader-of.readers
 */
const READERS: readonly (readonly [RegExp, Reader])[] = [
  [/\.(?:[cm]?jsx?)$/u, GRAMMAR.javascript],
  [/\.(?:[cm]?ts)$/u, GRAMMAR.typescript],
  [/\.tsx$/u, GRAMMAR.tsx],
  [/\.rs$/u, GRAMMAR.rust],
  [/\.(?:cs|csx)$/u, GRAMMAR["c-sharp"]],
  [/\.(?:sh|bash|zsh|ksh)$/u, GRAMMAR.bash],
  [/(?:^|\/)\.(?:vite-hooks|husky|githooks)\/[^./][^/]*$/u, GRAMMAR.bash],
  [/\.(?:ps1|psm1|psd1)$/u, GRAMMAR.powershell],
  [/\.(?:c|h|cc|cpp|cxx|hpp|hh|m|mm|glsl|frag|vert|comp|wgsl|hlsl|metal)$/u, GRAMMAR.cpp],
  [/\.(?:css|pcss)$/u, GRAMMAR.css],
  [/\.(?:html?|vue|svelte|astro)$/u, "html"],
  [/\.(?:xml|xaml|plist|resx|props|targets|[a-z]+proj|manifest|nuspec)$/u, "xml"],
  [/\.ya?ml$/u, "yaml"],
  [/\.toml$/u, "toml"],
  [/\.sql$/u, "sql"],
  [/(?:^|\/)(?:Dockerfile|Containerfile)(?:\.[^/]+)?$|\.dockerfile$/u, "dockerfile"],
];

/**
 * Maps interpreter lines to comment syntax for scripts without a known extension.
 * @hime5 msch.reader-of.shebang-readers
 */
const SHEBANG_READERS: readonly (readonly [RegExp, Reader])[] = [
  [/^#!.*\b(?:ba|z|k|da)?sh\b/u, GRAMMAR.bash],
  [/^#!.*\b(?:node|bun|deno|tsx)\b/u, GRAMMAR.javascript],
  [/^#!.*\bpwsh\b/u, GRAMMAR.powershell],
];

/** Comment syntax chosen from a file's interpreter line, if it has one. */
const shebangReader = (source: string): Option.Option<readonly [RegExp, Reader]> => {
  if (!Str.startsWith(SHEBANG)(source)) {
    return Option.none();
  }
  return pipe(
    SHEBANG_READERS,
    Arr.findFirst(([pattern]) => pattern.test(source)),
  );
};

/**
 * Comment syntax of a file from its name, or from its interpreter line when the name says nothing.
 */
export const readerOf =
  (name: string) =>
  (source: string): Option.Option<Reader> =>
    pipe(
      READERS,
      Arr.findFirst(([pattern]) => pattern.test(name)),
      Option.orElse(() => shebangReader(source)),
      Option.map(([, reader]) => reader),
    );
