import {
  JSX_MODULE_EXTENSIONS,
  SCRIPT_LANGUAGE,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { isContainerfileName } from "@r_masseater/msch-workspace/scanned-files";
import { shebangTokens } from "@r_masseater/msch-workspace/text-position";
import { baseName, parent } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { GRAMMAR, MARKUP } from "./comment-readers.ts";
import type { Reader } from "./comment-readers.ts";
import { CONFIG_READER } from "./found-comment.ts";

const jsxModuleReader = (ext: string): Reader => {
  if (Str.endsWith(SCRIPT_LANGUAGE.tsx)(ext)) {
    return GRAMMAR.tsx;
  }
  return GRAMMAR.javascript;
};

/** @hime5 msch.reader-of.readers-by-extension */
const READERS_BY_EXTENSION: Readonly<Record<string, Reader>> = {
  ".js": GRAMMAR.javascript,
  ".jsx": GRAMMAR.javascript,
  ".mjs": GRAMMAR.javascript,
  ".cjs": GRAMMAR.javascript,
  ".ts": GRAMMAR.typescript,
  ".mts": GRAMMAR.typescript,
  ".cts": GRAMMAR.typescript,
  ".tsx": GRAMMAR.tsx,
  ".rs": GRAMMAR.rust,
  ".cs": GRAMMAR["c-sharp"],
  ".csx": GRAMMAR["c-sharp"],
  ".sh": GRAMMAR.bash,
  ".bash": GRAMMAR.bash,
  ".zsh": GRAMMAR.bash,
  ".ksh": GRAMMAR.bash,
  ".ps1": GRAMMAR.powershell,
  ".psm1": GRAMMAR.powershell,
  ".psd1": GRAMMAR.powershell,
  ".c": GRAMMAR.cpp,
  ".h": GRAMMAR.cpp,
  ".cc": GRAMMAR.cpp,
  ".cpp": GRAMMAR.cpp,
  ".cxx": GRAMMAR.cpp,
  ".hpp": GRAMMAR.cpp,
  ".hh": GRAMMAR.cpp,
  ".m": GRAMMAR.cpp,
  ".mm": GRAMMAR.cpp,
  ".glsl": GRAMMAR.cpp,
  ".frag": GRAMMAR.cpp,
  ".vert": GRAMMAR.cpp,
  ".comp": GRAMMAR.cpp,
  ".wgsl": GRAMMAR.cpp,
  ".hlsl": GRAMMAR.cpp,
  ".metal": GRAMMAR.cpp,
  ".css": GRAMMAR.css,
  ".pcss": GRAMMAR.css,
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
  ".toml": CONFIG_READER.toml,
  ".sql": CONFIG_READER.sql,
  ".dockerfile": CONFIG_READER.dockerfile,
};

/** @hime5 msch.reader-of.hook-directories */
const HOOK_DIRECTORIES = new Set([".vite-hooks", ".husky", ".githooks"]);

/** @hime5 msch.reader-of.shebang-interpreters */
const SHEBANG_INTERPRETERS: Readonly<Record<string, Reader>> = {
  sh: GRAMMAR.bash,
  bash: GRAMMAR.bash,
  zsh: GRAMMAR.bash,
  ksh: GRAMMAR.bash,
  dash: GRAMMAR.bash,
  node: GRAMMAR.javascript,
  bun: GRAMMAR.javascript,
  deno: GRAMMAR.javascript,
  tsx: GRAMMAR.javascript,
  pwsh: GRAMMAR.powershell,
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
    return Option.some<Reader>(GRAMMAR.bash);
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
