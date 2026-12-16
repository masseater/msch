import { baseName, parent } from "@r_masseater/quinvaro/path";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { shebangTokens } from "#/text-position.ts";

import { GRAMMAR } from "./comment-readers.ts";
import type { Reader } from "./comment-readers.ts";

/** @hime5 msch.reader-of.readers-by-extension */
const READERS_BY_EXTENSION: Readonly<Record<string, Reader>> = {
  ".js": GRAMMAR.javascript,
  ".jsx": GRAMMAR.javascript,
  ".mjs": GRAMMAR.javascript,
  ".mjsx": GRAMMAR.javascript,
  ".cjs": GRAMMAR.javascript,
  ".cjsx": GRAMMAR.javascript,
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
  ".htm": "html",
  ".html": "html",
  ".vue": "html",
  ".svelte": "html",
  ".astro": "html",
  ".xml": "xml",
  ".xaml": "xml",
  ".plist": "xml",
  ".resx": "xml",
  ".props": "xml",
  ".targets": "xml",
  ".manifest": "xml",
  ".nuspec": "xml",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "toml",
  ".sql": "sql",
  ".dockerfile": "dockerfile",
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

const isDockerfileName = (base: string): boolean =>
  base === "Dockerfile" ||
  base === "Containerfile" ||
  Str.startsWith("Dockerfile.")(base) ||
  Str.startsWith("Containerfile.")(base);

const isProjectXmlExtension = (extension: string): boolean =>
  Str.startsWith(".")(extension) &&
  Str.endsWith("proj")(extension) &&
  extension.length > PROJECT_XML_SUFFIX.length;

const isHookScript = (name: string, base: string): boolean =>
  Str.isNonEmpty(base) &&
  !Str.startsWith(".")(base) &&
  HOOK_DIRECTORIES.has(baseName(parent(name)));

const specialReader = (name: string, base: string, extension: string): Option.Option<Reader> => {
  if (isProjectXmlExtension(extension)) {
    return Option.some<Reader>("xml");
  }
  if (isDockerfileName(base)) {
    return Option.some<Reader>("dockerfile");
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
