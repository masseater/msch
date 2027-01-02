import {
  JSX_MODULE_EXTENSIONS,
  SCRIPT_LANGUAGE,
  SHELL_INTERPRETERS,
  TOML_EXTENSION,
  TREE_SITTER_GRAMMAR,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { isContainerfileName } from "@r_masseater/msch-workspace/scanned-files";
import { shebangTokens } from "@r_masseater/msch-workspace/text-position";
import { baseName, parent } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { MARKUP, SHELL_GRAMMAR } from "./comment-readers.ts";
import type { Reader } from "./comment-readers.ts";
import { CONFIG_READER } from "./found-comment.ts";

const jsxModuleReader = (ext: string): Reader => {
  if (Str.endsWith(SCRIPT_LANGUAGE.tsx)(ext)) {
    return TREE_SITTER_GRAMMAR.tsx;
  }
  return TREE_SITTER_GRAMMAR.javascript;
};

/** @hime5 msch.reader-of.readers-by-extension */
const READERS_BY_EXTENSION: Readonly<Record<string, Reader>> = {
  ".js": TREE_SITTER_GRAMMAR.javascript,
  ".jsx": TREE_SITTER_GRAMMAR.javascript,
  ".mjs": TREE_SITTER_GRAMMAR.javascript,
  ".cjs": TREE_SITTER_GRAMMAR.javascript,
  ".ts": TREE_SITTER_GRAMMAR.typescript,
  ".mts": TREE_SITTER_GRAMMAR.typescript,
  ".cts": TREE_SITTER_GRAMMAR.typescript,
  ".tsx": TREE_SITTER_GRAMMAR.tsx,
  ".rs": TREE_SITTER_GRAMMAR.rust,
  ".cs": TREE_SITTER_GRAMMAR["c-sharp"],
  ".csx": TREE_SITTER_GRAMMAR["c-sharp"],
  ...Rec.fromEntries(
    pipe(
      SHELL_INTERPRETERS,
      Arr.map((name) => [`.${name}`, SHELL_GRAMMAR.bash] as const),
    ),
  ),
  ".ps1": SHELL_GRAMMAR.powershell,
  ".psm1": SHELL_GRAMMAR.powershell,
  ".psd1": SHELL_GRAMMAR.powershell,
  ".c": TREE_SITTER_GRAMMAR.cpp,
  ".h": TREE_SITTER_GRAMMAR.cpp,
  ".cc": TREE_SITTER_GRAMMAR.cpp,
  ".cpp": TREE_SITTER_GRAMMAR.cpp,
  ".cxx": TREE_SITTER_GRAMMAR.cpp,
  ".hpp": TREE_SITTER_GRAMMAR.cpp,
  ".hh": TREE_SITTER_GRAMMAR.cpp,
  ".m": TREE_SITTER_GRAMMAR.cpp,
  ".mm": TREE_SITTER_GRAMMAR.cpp,
  ".glsl": TREE_SITTER_GRAMMAR.cpp,
  ".frag": TREE_SITTER_GRAMMAR.cpp,
  ".vert": TREE_SITTER_GRAMMAR.cpp,
  ".comp": TREE_SITTER_GRAMMAR.cpp,
  ".wgsl": TREE_SITTER_GRAMMAR.cpp,
  ".hlsl": TREE_SITTER_GRAMMAR.cpp,
  ".metal": TREE_SITTER_GRAMMAR.cpp,
  ".css": TREE_SITTER_GRAMMAR.css,
  ".pcss": TREE_SITTER_GRAMMAR.css,
  ".htm": MARKUP.html,
  ".html": MARKUP.html,
  ".vue": MARKUP.html,
  ".svelte": MARKUP.html,
  ".astro": MARKUP.html,
  ".xml": MARKUP.xml,
  ".xaml": MARKUP.xml,
  ".plist": MARKUP.xml,
  ".resx": MARKUP.xml,
  ".props": MARKUP.xml,
  ".targets": MARKUP.xml,
  ".manifest": MARKUP.xml,
  ".nuspec": MARKUP.xml,
  ...Rec.fromEntries(
    pipe(
      YAML_EXTENSIONS,
      Arr.map((extension) => [extension, CONFIG_READER.yaml] as const),
    ),
  ),
  [TOML_EXTENSION]: CONFIG_READER.toml,
  ".sql": CONFIG_READER.sql,
  ".dockerfile": CONFIG_READER.dockerfile,
};

/** @hime5 msch.reader-of.hook-directories */
const HOOK_DIRECTORIES = new Set([".vite-hooks", ".husky", ".githooks"]);

/** @hime5 msch.reader-of.shebang-interpreters */
const SHEBANG_INTERPRETERS: Readonly<Record<string, Reader>> = {
  ...Rec.fromEntries(
    pipe(
      SHELL_INTERPRETERS,
      Arr.map((name) => [name, SHELL_GRAMMAR.bash] as const),
    ),
  ),
  node: TREE_SITTER_GRAMMAR.javascript,
  bun: TREE_SITTER_GRAMMAR.javascript,
  deno: TREE_SITTER_GRAMMAR.javascript,
  tsx: TREE_SITTER_GRAMMAR.typescript,
  pwsh: SHELL_GRAMMAR.powershell,
};

/** @hime5 msch.reader-of.project-xml-suffix */
const PROJECT_XML_SUFFIX = ".proj";

const isProjectXmlExtension = (extension: string): boolean =>
  Str.startsWith(".")(extension) &&
  Str.endsWith("proj")(extension) &&
  extension.length > PROJECT_XML_SUFFIX.length;

const isHookScript = (name: string, base: string): boolean =>
  Str.isNonEmpty(base) &&
  !Str.startsWith(".")(base) &&
  HOOK_DIRECTORIES.has(baseName(parent(name)));

const specialReader = (name: string, base: string, extension: string): Option.Option<Reader> => {
  if (Arr.contains(JSX_MODULE_EXTENSIONS, extension)) {
    return Option.some(jsxModuleReader(extension));
  }
  if (isProjectXmlExtension(extension)) {
    return Option.some<Reader>(MARKUP.xml);
  }
  if (isContainerfileName(base)) {
    return Option.some<Reader>(CONFIG_READER.dockerfile);
  }
  if (isHookScript(name, base)) {
    return Option.some<Reader>(SHELL_GRAMMAR.bash);
  }
  return Option.none();
};

const readerByPath = (name: string): Option.Option<Reader> => {
  const base = baseName(name);
  const extension = extname(base);
  return pipe(
    Rec.get(READERS_BY_EXTENSION, extension),
    Option.orElse(() => specialReader(name, base, extension)),
  );
};

/** @hime5 msch.reader-of.code-readers */
const CODE_READERS: ReadonlySet<string> = new Set([
  ...Rec.values(TREE_SITTER_GRAMMAR),
  ...Rec.values(SHELL_GRAMMAR),
]);

/** @internal */
export const isCodeFile = (name: string): boolean =>
  Option.exists(readerByPath(name), (reader) => CODE_READERS.has(reader));

const shebangReader = (source: string): Option.Option<Reader> =>
  pipe(
    shebangTokens(source),
    Option.flatMap((tokens) =>
      pipe(
        tokens,
        Arr.map(baseName),
        Arr.map((token) => Rec.get(SHEBANG_INTERPRETERS, token)),
        Arr.getSomes,
        Arr.head,
      ),
    ),
  );

export const readerOf =
  (name: string) =>
  (source: string): Option.Option<Reader> =>
    pipe(
      readerByPath(name),
      Option.orElse(() => shebangReader(source)),
    );
