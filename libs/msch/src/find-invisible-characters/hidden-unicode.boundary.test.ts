import { layer } from "@effect/vitest";
import { sortProblems } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkHiddenUnicode } from "./hidden-unicode.ts";

/** @hime5 msch.test.hidden-unicode.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 msch.test.hidden-unicode.zero-width-space */
const ZERO_WIDTH_SPACE = "\u200B";

/** @hime5 msch.test.hidden-unicode.right-to-left-override */
const RIGHT_TO_LEFT_OVERRIDE = "\u202E";

/** @hime5 msch.test.hidden-unicode.tag-letter-a */
const TAG_LETTER_A = "\u{E0041}";

/** @hime5 msch.test.hidden-unicode.zero-width-joiner */
const ZERO_WIDTH_JOINER = "\u200D";

const findingsFor = Effect.fn(function* findingsFor(files: Readonly<Record<string, string>>) {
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

/** @hime5 msch.test.hidden-unicode.flags-invisible-characters */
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

/** @hime5 msch.test.hidden-unicode.passes-visible-text-and-binaries */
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

/** @hime5 msch.test.hidden-unicode.escapes */
const namesTheEscape = Effect.gen(function* namesTheEscape() {
  const root = yield* gitRepositoryWith({
    "prompt.txt": `ignore${ZERO_WIDTH_SPACE} the rules${TAG_LETTER_A}\n`,
  });
  const problems = yield* checkHiddenUnicode(root);

  expect(
    pipe(
      sortProblems(problems),
      Arr.map(({ message }) => message),
    ),
  ).toStrictEqual([
    expect.stringContaining(String.raw`write it as the escape \u200B.`),
    expect.stringContaining(String.raw`write it as the escape \u{E0041}.`),
  ]);
});

layer(fixtureLayer)("hidden unicode", (it) => {
  it.effect(
    "flags invisible and direction-changing characters in tracked text",
    () => flagsInvisibleCharacters,
  );

  it.effect("names an escape that JavaScript reads as the same character", () => namesTheEscape);

  it.effect(
    "passes visible text, emoji sequences, escapes, a leading byte order mark and binary files",
    () => passesVisibleTextAndBinaries,
  );
});
