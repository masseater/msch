import { MARKDOWN_EXTENSION, NODE_MODULES_DIRECTORY } from "@r_masseater/glossary";
import { afterPrefix, hasExtension, segments } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

import { gfmDescendants, isShellCodeLanguage, readGfm } from "#/gfm-markdown/index.ts";
import { packageNameOf } from "#/package-name/index.ts";
import { launchesIn } from "#/shell-launches/index.ts";

import type { Reading } from "./file-uses.ts";

/** @hime5 msch.skill-dependencies.skills-directory */
const SKILLS = "skills";

/** @hime5 msch.skill-dependencies.installed-prefixes */
const INSTALLED_PREFIXES: readonly string[] = [
  `\${CLAUDE_PLUGIN_ROOT}/${NODE_MODULES_DIRECTORY}/`,
  `$CLAUDE_PLUGIN_ROOT/${NODE_MODULES_DIRECTORY}/`,
];

const isDocument = hasExtension([MARKDOWN_EXTENSION]);

const shellCodeIn = (text: string): readonly string[] =>
  pipe(
    gfmDescendants(readGfm(text)),
    Arr.filter(
      ({ type, lang }) => type === "code" && Predicate.isString(lang) && isShellCodeLanguage(lang),
    ),
    Arr.map(({ value }) => value),
    Arr.filter(Predicate.isString),
  );

const installedPackageOf = (word: string): readonly string[] =>
  pipe(
    INSTALLED_PREFIXES,
    Arr.map((prefix) => pipe(word, afterPrefix(prefix), Option.map(packageNameOf))),
    Arr.getSomes,
  );

/**
 * @hime5 msch.skill-dependencies.reading
 * @internal
 */
export const skillCommands: Reading = {
  covers: (file) => isDocument(file) && Arr.contains(segments(file), SKILLS),
  mayName: () => Str.includes(NODE_MODULES_DIRECTORY),
  namesIn: ({ text }) =>
    Effect.sync(() =>
      pipe(
        shellCodeIn(text),
        Arr.flatMap(launchesIn),
        Arr.flatMap(({ words }) => words),
        Arr.flatMap(installedPackageOf),
      ),
    ),
};
