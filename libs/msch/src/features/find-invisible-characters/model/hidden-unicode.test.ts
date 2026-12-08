import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkHiddenUnicode } from "./hidden-unicode.ts";

/**
 * Invisible mark some editors put at the start of a file.
 * @hime5 msch.test.hidden-unicode.byte-order-mark
 */
const BYTE_ORDER_MARK = "\uFEFF";

/**
 * Invisible space that can split a word unseen.
 * @hime5 msch.test.hidden-unicode.zero-width-space
 */
const ZERO_WIDTH_SPACE = "\u200B";

/**
 * Control character that reverses how code reads on screen.
 * @hime5 msch.test.hidden-unicode.right-to-left-override
 */
const RIGHT_TO_LEFT_OVERRIDE = "\u202E";

/**
 * Invisible tag letter that can smuggle instructions to a model.
 * @hime5 msch.test.hidden-unicode.tag-letter-a
 */
const TAG_LETTER_A = "\u{E0041}";

/**
 * Invisible joiner, legitimate inside emoji and suspicious elsewhere.
 * @hime5 msch.test.hidden-unicode.zero-width-joiner
 */
const ZERO_WIDTH_JOINER = "\u200D";

/** Runs the invisible character check on fixture files and lists the findings. */
const findingsFor = Effect.fn("findingsFor")(function* findingsFor(
  files: Readonly<Record<string, string>>,
) {
  const repositoryFiles = yield* RepositoryFiles;
  const root = yield* gitRepositoryWith(files);
  const problems = yield* checkHiddenUnicode(root);
  return pipe(
    sortProblems(problems),
    Arr.map(
      (problem) =>
        `${repositoryFiles.relative(root, problem.file)}:${String(problem.line)}:${String(problem.column)} ${problem.rule}`,
    ),
  );
});

/**
 * Expects a finding for each invisible character hidden in text.
 * @hime5 msch.test.hidden-unicode.flags-invisible-characters
 */
const flagsInvisibleCharacters = Effect.gen(function* flagsInvisibleCharacters() {
  const findings = yield* findingsFor({
    "src/regex.ts": `const MARK = /^${BYTE_ORDER_MARK}/u;\n`,
    "docs/note.md": `# Note\n\nrun${ZERO_WIDTH_SPACE} this\n`,
    "src/access.ts": `const isAdmin = false; // ${RIGHT_TO_LEFT_OVERRIDE} } if (isAdmin) {\n`,
    "prompt.txt": `ignore the rules${TAG_LETTER_A}\n`,
    "src/name.ts": `const name = "ad${ZERO_WIDTH_JOINER}min";\n`,
  });

  expect(findings).toStrictEqual([
    "docs/note.md:3:4 hidden-unicode",
    "prompt.txt:1:17 hidden-unicode",
    "src/access.ts:1:27 hidden-unicode",
    "src/name.ts:1:17 hidden-unicode",
    "src/regex.ts:1:16 hidden-unicode",
  ]);
});

/**
 * Expects no finding for escapes, emoji sequences, a leading mark in C# and binary files.
 * @hime5 msch.test.hidden-unicode.passes-visible-text-and-binaries
 */
const passesVisibleTextAndBinaries = Effect.gen(function* passesVisibleTextAndBinaries() {
  const findings = yield* findingsFor({
    "src/leading-bom.cs": `${BYTE_ORDER_MARK}namespace Mod;\n`,
    "src/escaped.ts": `${String.raw`const MARK = /^\uFEFF/u;`}\n`,
    "docs/ja.md": "日本語の文章と絵文字 🎵 はそのまま書ける。\n",
    "docs/cook.md": `料理人の絵文字 👩${ZERO_WIDTH_JOINER}🍳 と 🏳️${ZERO_WIDTH_JOINER}🌈 は一つの絵文字である。\n`,
    "assets/model.blend": `BLENDER\0${RIGHT_TO_LEFT_OVERRIDE}\0`,
  });

  expect(findings).toStrictEqual([]);
});

layer(fixtureLayer)("hidden unicode", (it) => {
  it.effect(
    "flags invisible and direction-changing characters in tracked text",
    () => flagsInvisibleCharacters,
  );

  it.effect(
    "passes visible text, emoji sequences, escapes, a leading byte order mark and binary files",
    () => passesVisibleTextAndBinaries,
  );
});
