import { layer } from "@effect/vitest";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { fixtureLayer, gitRepositoryWith } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { expect } from "vite-plus/test";

import { checkReadmeSkills } from "./readme-skills.ts";

/** @hime5 msch.test.readme-skills.start */
const START = "<!-- skills:generated -->";

/** @hime5 msch.test.readme-skills.single */
const SINGLE = 1;

/** @hime5 msch.test.readme-skills.end */
const END = "<!-- /skills:generated -->";

const skillFile = (frontmatter: readonly string[], body: string): string =>
  pipe(["---", ...frontmatter, "---", "", body, ""], Arr.join("\n"));

/** @hime5 msch.test.readme-skills.table */
const TABLE = pipe(
  [
    "| 呼び出し | 使う場面 | 本体のスキル |",
    "| --- | --- | --- |",
    "| `/sample:build` | Build the site. |  |",
    "| `/sample:do-build [名前]` | サイトを作る。 | `sample:build` |",
  ],
  Arr.join("\n"),
);

/** @hime5 msch.test.readme-skills.repository */
const REPOSITORY: Readonly<Record<string, string>> = {
  "pnpm-workspace.yaml": "packages:\n  - plugins/*\n",
  "package.json": '{ "name": "example", "private": true }\n',
  "plugins/sample/package.json": '{ "name": "sample", "private": true }\n',
  "plugins/sample/.claude-plugin/plugin.json": '{ "name": "sample" }\n',
  "plugins/sample/skills/build/SKILL.md": skillFile(
    ["name: build", "description: Build the site. Use when the site changes."],
    "# build",
  ),
  "plugins/sample/skills/do-build/SKILL.md": skillFile(
    [
      "name: do-build",
      "description: サイトを作る。何度でも呼べる。",
      'argument-hint: "[名前]"',
      "disable-model-invocation: true",
    ],
    "# do-build\n\nサイトを作る（<skill:sample#build>）。",
  ),
  "plugins/sample/README.md": "# sample\n\n説明。\n",
  "plugins/plain/package.json": '{ "name": "plain", "private": true }\n',
  "plugins/plain/README.md": "# plain\n",
};

const readmeOf = Effect.fn(function* readmeOf(root: string, plugin: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, "plugins", plugin, "README.md"));
  return Option.getOrElse(text, () => "");
});

/** @hime5 msch.test.readme-skills.appends-the-section-when-the-readme-has-none */
const appendsTheSectionWhenTheReadmeHasNone = Effect.gen(
  function* appendsTheSectionWhenTheReadmeHasNone() {
    const files = yield* RepositoryFiles;
    const root = yield* gitRepositoryWith(REPOSITORY);
    const first = yield* checkReadmeSkills(root);
    const written = yield* readmeOf(root, "sample");
    const second = yield* checkReadmeSkills(root);

    expect(
      pipe(
        first,
        Arr.map(({ file, rule }) => `${files.relative(root, file)} ${rule}`),
      ),
    ).toStrictEqual(["plugins/sample/README.md readme-skills"]);
    expect(written).toBe(`# sample\n\n説明。\n\n## スキル\n\n${START}\n\n${TABLE}\n\n${END}\n`);
    expect(second).toStrictEqual([]);
  },
);

/** @hime5 msch.test.readme-skills.replaces-only-the-generated-block */
const replacesOnlyTheGeneratedBlock = Effect.gen(function* replacesOnlyTheGeneratedBlock() {
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "plugins/sample/README.md": `# sample\n\n## スキル\n\n${START}\nold\n${END}\n\n## 使い方\n\n手順。\n`,
  });
  const found = yield* checkReadmeSkills(root);
  const written = yield* readmeOf(root, "sample");

  expect(found).toHaveLength(SINGLE);
  expect(written).toBe(
    `# sample\n\n## スキル\n\n${START}\n\n${TABLE}\n\n${END}\n\n## 使い方\n\n手順。\n`,
  );
});

/** @hime5 msch.test.readme-skills.escapes-pipes-in-the-description */
const escapesPipesInTheDescription = Effect.gen(function* escapesPipesInTheDescription() {
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "plugins/sample/skills/build/SKILL.md": skillFile(
      ["name: build", "description: a | b. Use it."],
      "# build",
    ),
  });
  yield* checkReadmeSkills(root);
  const written = yield* readmeOf(root, "sample");

  expect(written).toContain("| `/sample:build` | a \\| b. |  |");
});

/** @hime5 msch.test.readme-skills.writes-english-labels-in-a-published-package */
const writesEnglishLabelsInAPublishedPackage = Effect.gen(
  function* writesEnglishLabelsInAPublishedPackage() {
    const root = yield* gitRepositoryWith({
      ...REPOSITORY,
      "plugins/sample/package.json": '{ "name": "sample", "version": "1.0.0" }\n',
      "plugins/sample/README.md": "# sample\n\nA sample.\n",
    });
    yield* checkReadmeSkills(root);
    const written = yield* readmeOf(root, "sample");

    expect(written).toContain(
      `## Skills\n\n${START}\n\n| Command | When to use | Skill it runs |\n| --- | --- | --- |\n`,
    );
  },
);

/** @hime5 msch.test.readme-skills.aligned */
const ALIGNED = pipe(
  [
    "| 呼び出し                  | 使う場面        | 本体のスキル    |",
    "| ------------------------- | --------------- | --------------- |",
    "| `/sample:build`           | Build the site. |                 |",
    "| `/sample:do-build [名前]` | サイトを作る。  | `sample:build`  |",
  ],
  Arr.join("\n"),
);

/** @hime5 msch.test.readme-skills.accepts-the-table-as-the-formatter-aligns-it */
const acceptsTheTableAsTheFormatterAlignsIt = Effect.gen(
  function* acceptsTheTableAsTheFormatterAlignsIt() {
    const readme = `# sample\n\n## スキル\n\n${START}\n\n${ALIGNED}\n\n${END}\n`;
    const root = yield* gitRepositoryWith({ ...REPOSITORY, "plugins/sample/README.md": readme });
    const found = yield* checkReadmeSkills(root);
    const written = yield* readmeOf(root, "sample");

    expect(found).toStrictEqual([]);
    expect(written).toBe(readme);
  },
);

/** @hime5 msch.test.readme-skills.ignores-markers-shown-in-a-code-fence */
const ignoresMarkersShownInACodeFence = Effect.gen(function* ignoresMarkersShownInACodeFence() {
  const sample = `\`\`\`html\n${START}\nold\n${END}\n\`\`\`\n`;
  const root = yield* gitRepositoryWith({
    ...REPOSITORY,
    "plugins/sample/README.md": `# sample\n\n${sample}`,
  });
  yield* checkReadmeSkills(root);
  const written = yield* readmeOf(root, "sample");

  expect(written).toBe(`# sample\n\n${sample}\n## スキル\n\n${START}\n\n${TABLE}\n\n${END}\n`);
});

/** @hime5 msch.test.readme-skills.leaves-workspaces-without-a-plugin-alone */
const leavesWorkspacesWithoutAPluginAlone = Effect.gen(
  function* leavesWorkspacesWithoutAPluginAlone() {
    const root = yield* gitRepositoryWith(REPOSITORY);
    yield* checkReadmeSkills(root);
    const plain = yield* readmeOf(root, "plain");

    expect(plain).toBe("# plain\n");
  },
);

layer(fixtureLayer)("a plugin README lists the skills of the plugin", (it) => {
  it.effect(
    "appends the section when the README has none",
    () => appendsTheSectionWhenTheReadmeHasNone,
  );

  it.effect("replaces only the generated block", () => replacesOnlyTheGeneratedBlock);

  it.effect("escapes pipes in the description", () => escapesPipesInTheDescription);

  it.effect(
    "writes English labels in a package published to npm",
    () => writesEnglishLabelsInAPublishedPackage,
  );

  it.effect(
    "accepts the table as the formatter aligns it",
    () => acceptsTheTableAsTheFormatterAlignsIt,
  );

  it.effect("ignores markers shown in a code fence", () => ignoresMarkersShownInACodeFence);

  it.effect("leaves workspaces without a plugin alone", () => leavesWorkspacesWithoutAPluginAlone);
});
