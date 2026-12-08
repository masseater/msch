import { Array as Arr, pipe } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { SKILLS_END, SKILLS_START } from "#/shared/workspace/index.ts";

import { enumerationSignals } from "./enumeration-signals.ts";

/**
 * Skill and plugin names that the enumeration fixtures list.
 * @hime5 msch.enumeration-signals.test.entities
 */
const ENTITIES = [
  "alpha-check",
  "beta-check",
  "gamma-check",
  "delta-check",
  "epsilon-check",
  "cogload",
  "house-skills",
];

/**
 * Number of entities a table fixture lists.
 * @hime5 msch.enumeration-signals.test.table-rows
 */
const FIVE = 5;

/**
 * Number of entities a short list fixture lists.
 * @hime5 msch.enumeration-signals.test.short-list
 */
const TWO = 2;

/**
 * Line separator of the fixture documents.
 * @hime5 msch.enumeration-signals.test.newline
 */
const NEWLINE = "\n";

/** Writes Markdown table rows that name the first entities. */
const rowsFor = (): readonly string[] =>
  pipe(
    ENTITIES,
    Arr.take(FIVE),
    Arr.map((entity) => `| \`/p:${entity}\` | text |`),
  );

/** Writes Markdown list items that name the given number of entities. */
const itemsFor = (count: number): readonly string[] =>
  pipe(
    ENTITIES,
    Arr.take(count),
    Arr.map((entity) => `- ${entity}: text`),
  );

/** Reads the enumeration signals of a fixture document. */
const signals = (file: string, text: string): readonly unknown[] =>
  enumerationSignals(ENTITIES)(file, text);

describe("enumerationSignals in prose", () => {
  it("flags a line that names many skills", () => {
    const text = "run `alpha-check`、`beta-check`、`gamma-check` and `delta-check` in this order";

    expect(signals("SKILL.md", text)).not.toStrictEqual([]);
  });

  it("passes a line that names a few skills", () => {
    const text = "`alpha-check` follows `beta-check` and `gamma-check`";

    expect(signals("SKILL.md", text)).toStrictEqual([]);
  });

  it("flags a table with a row for every skill", () => {
    const text = pipe(["| a | b |", ...rowsFor()], Arr.join(NEWLINE));

    expect(signals("README.md", text)).not.toStrictEqual([]);
  });

  it("flags a list with an item for every skill", () => {
    const text = Arr.join(itemsFor(FIVE), NEWLINE);

    expect(signals("README.md", text)).not.toStrictEqual([]);
  });

  it("passes a short list of skills", () => {
    const text = Arr.join(itemsFor(TWO), NEWLINE);

    expect(signals("README.md", text)).toStrictEqual([]);
  });

  it("ignores a generated block, which the README check keeps in step with the skills", () => {
    const text = pipe([SKILLS_START, ...rowsFor(), SKILLS_END], Arr.join(NEWLINE));

    expect(signals("README.md", text)).toStrictEqual([]);
  });

  it("ignores skill names inside a code block when counting names per line", () => {
    const text = pipe(
      ["```", "alpha-check beta-check gamma-check delta-check", "```"],
      Arr.join(NEWLINE),
    );

    expect(signals("SKILL.md", text)).toStrictEqual([]);
  });
});

describe("enumerationSignals for flags", () => {
  const command = "tool --server one --server two --server three --seed 1";

  it("flags a flag given a different value each time, in prose and in a code block", () => {
    expect(signals("usecase.md", `\`${command}\``)).not.toStrictEqual([]);

    const fenced = pipe(["```sh", command, "```"], Arr.join(NEWLINE));

    expect(signals("usecase.md", fenced)).not.toStrictEqual([]);
  });

  it("passes a flag given one value, and a flag repeated for a value that changes", () => {
    expect(signals("usecase.md", "tool --server <name> --seed 1")).toStrictEqual([]);
    expect(signals("usecase.md", "tool --server one --server two")).toStrictEqual([]);
  });
});

describe("enumerationSignals in code", () => {
  it("flags an array that lists many plugins, as strings or as paths built from them", () => {
    const strings = 'const roots = ["alpha-check", "beta-check", "gamma-check", "delta-check"];';
    const paths =
      'const roots = [join(dir, "alpha-check"), join(dir, "beta-check"), join(dir, "gamma-check"), join(dir, "delta-check")];';

    expect(signals("list.test.ts", strings)).not.toStrictEqual([]);
    expect(signals("list.test.ts", paths)).not.toStrictEqual([]);
  });

  it("passes an array that names a few plugins, and a rule table keyed by something else", () => {
    expect(signals("few.test.ts", 'const roots = ["alpha-check", "beta-check"];')).toStrictEqual(
      [],
    );

    const table =
      "const rules = [{ skill: 'alpha-check' }, { skill: 'beta-check' }, { skill: 'gamma-check' }, { skill: 'delta-check' }];";

    expect(signals("table.ts", table)).toStrictEqual([]);
  });
});
