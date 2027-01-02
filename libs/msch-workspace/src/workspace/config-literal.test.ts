import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Match, Option, Record as Rec, pipe } from "effect";
import { array, constant, constantFrom, letrec, oneof, record, uniqueArray } from "fast-check";
import type { Arbitrary } from "fast-check";
import { parse } from "rolldown/utils";

import { keyValues, literalOf, nestedValues, stringsIn } from "./config-literal.ts";
import type { Literal } from "./config-literal.ts";

/** @hime5 msch.test.config-literal.runs */
const RUNS = 400;

/** @hime5 msch.test.config-literal.replay-seed */
const REPLAY_SEED = 1;

/** @hime5 msch.test.config-literal.at-least */
const AT_LEAST = 1;

/** @hime5 msch.test.config-literal.scalar-number */
const SCALAR_NUMBER = 1;

/** @hime5 msch.test.config-literal.most-children */
const MOST_CHILDREN = 3;

/** @hime5 msch.test.config-literal.deepest */
const DEEPEST = 4;

/** @hime5 msch.test.config-literal.object-weight */
const OBJECT_WEIGHT = 6;

/** @hime5 msch.test.config-literal.wrapped-weight */
const WRAPPED_WEIGHT = 3;

/** @hime5 msch.test.config-literal.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REPLAY_SEED];

/** @hime5 msch.test.config-literal.outer */
const OUTER = "run";

/** @hime5 msch.test.config-literal.inner */
const INNER = "tasks";

/** @hime5 msch.test.config-literal.wrapper */
type Wrapper = "parentheses" | "satisfies" | "type";

/** @hime5 msch.test.config-literal.quote */
type Quote = "double" | "template";

/** @hime5 msch.test.config-literal.entry */
interface Entry {
  readonly name: string;
  readonly isQuoted: boolean;
  readonly value: Tree;
}

/** @hime5 msch.test.config-literal.tree */
type Tree =
  | { readonly kind: "called"; readonly inner: Tree }
  | { readonly kind: "list"; readonly items: readonly Tree[] }
  | { readonly kind: "object"; readonly entries: readonly Entry[] }
  | { readonly kind: "scalar"; readonly value: boolean | number }
  | { readonly kind: "text"; readonly text: string; readonly quote: Quote }
  | { readonly kind: "wrapped"; readonly wrapper: Wrapper; readonly inner: Tree };

const entriesOf = (value: Arbitrary<Tree>): Arbitrary<Entry[]> => {
  const entry = record({
    name: constantFrom(OUTER, INNER, "lint"),
    isQuoted: constantFrom(true, false),
    value,
  });
  return uniqueArray(entry, {
    minLength: AT_LEAST,
    maxLength: MOST_CHILDREN,
    selector: ({ name }) => name,
  });
};

const kindOf = <const Kind extends Tree["kind"]>(kind: Kind): Arbitrary<Kind> => constant(kind);

const treeOf = (inner: Arbitrary<Tree>): Arbitrary<Tree> => {
  const wrapper = constantFrom<Wrapper>("parentheses", "satisfies", "type");
  const quote = constantFrom<Quote>("double", "template");
  const items = array(inner, { maxLength: MOST_CHILDREN });
  const object = record({ kind: kindOf("object"), entries: entriesOf(inner) });
  const wrapped = record({ kind: kindOf("wrapped"), wrapper, inner });
  return oneof(
    { maxDepth: DEEPEST },
    record({ kind: kindOf("scalar"), value: constantFrom(true, false, SCALAR_NUMBER) }),
    record({ kind: kindOf("text"), text: constantFrom("", "a", "表 b"), quote }),
    { weight: OBJECT_WEIGHT, arbitrary: object },
    { weight: WRAPPED_WEIGHT, arbitrary: wrapped },
    record({ kind: kindOf("list"), items }),
    record({ kind: kindOf("called"), inner }),
  );
};

/** @hime5 msch.test.config-literal.trees */
const trees = letrec<{ tree: Tree }>((tie) => ({ tree: treeOf(tie("tree")) }));

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const wrappedSource = (wrapper: Wrapper, inner: string): string =>
  Match.value(wrapper).pipe(
    Match.when("parentheses", () => `(${inner})`),
    Match.when("satisfies", () => `(${inner} satisfies Given)`),
    Match.when("type", () => `(${inner} as Given)`),
    Match.exhaustive,
  );

const textSource = (text: string, quote: Quote): string =>
  Match.value(quote).pipe(
    Match.when("double", () => `"${text}"`),
    Match.when("template", () => `\`${text}\``),
    Match.exhaustive,
  );

const keySource = (name: string, isQuoted: boolean): string => {
  if (isQuoted) {
    return `"${name}"`;
  }
  return name;
};

const sourceOf = (tree: Tree): string =>
  Match.value(tree).pipe(
    Match.discriminatorsExhaustive("kind")({
      called: ({ inner }) => `made(${sourceOf(inner)})`,
      list: ({ items }) => `[${pipe(items, Arr.map(sourceOf), Arr.join(", "))}]`,
      object: ({ entries }) => {
        const written = pipe(
          entries,
          Arr.map(
            ({ name, isQuoted, value }) => `${keySource(name, isQuoted)}: ${sourceOf(value)}`,
          ),
        );
        return `{ ${Arr.join(written, ", ")} }`;
      },
      scalar: ({ value }) => String(value),
      text: ({ text, quote }) => textSource(text, quote),
      wrapped: ({ wrapper, inner }) => wrappedSource(wrapper, sourceOf(inner)),
    }),
  );

const valueOf = (tree: Tree): Option.Option<Literal> =>
  Match.value(tree).pipe(
    Match.discriminatorsExhaustive("kind")({
      called: () => Option.none<Literal>(),
      list: ({ items }): Option.Option<Literal> => pipe(items, Arr.map(valueOf), Option.all),
      object: ({ entries }): Option.Option<Literal> =>
        pipe(
          entries,
          Arr.map(({ name, value }) =>
            pipe(
              valueOf(value),
              Option.map((literal) => [name, literal] as const),
            ),
          ),
          Option.all,
          Option.map(Rec.fromEntries),
        ),
      scalar: ({ value }) => Option.some<Literal>(value),
      text: ({ text }) => Option.some<Literal>(text),
      wrapped: ({ inner }) => valueOf(inner),
    }),
  );

const childrenIn = (tree: Tree): readonly Tree[] =>
  Match.value(tree).pipe(
    Match.discriminatorsExhaustive("kind")({
      called: ({ inner }): readonly Tree[] => [inner],
      list: ({ items }) => items,
      object: ({ entries }) =>
        pipe(
          entries,
          Arr.map(({ value }) => value),
        ),
      scalar: () => [],
      text: () => [],
      wrapped: ({ inner }) => [inner],
    }),
  );

const ownValue =
  (name: string) =>
  (tree: Tree): readonly Tree[] => {
    if (tree.kind === "wrapped") {
      return ownValue(name)(tree.inner);
    }
    if (tree.kind !== "object") {
      return [];
    }
    return pipe(
      tree.entries,
      Arr.filter((entry) => entry.name === name),
      Arr.map(({ value }) => value),
    );
  };

const allUnder =
  (find: (tree: Tree) => readonly Tree[]) =>
  (tree: Tree): readonly Tree[] => {
    const below = pipe(childrenIn(tree), Arr.flatMap(allUnder(find)));
    if (tree.kind === "object") {
      return [...find(tree), ...below];
    }
    return below;
  };

const textsIn = (tree: Tree): readonly string[] => {
  if (tree.kind === "text") {
    return [tree.text];
  }
  if (tree.kind === "object") {
    return pipe(
      tree.entries,
      Arr.flatMap(({ name, isQuoted, value }) => {
        const own = pipe(
          [name],
          Arr.filter(() => isQuoted),
        );
        return [...own, ...textsIn(value)];
      }),
    );
  }
  return pipe(childrenIn(tree), Arr.flatMap(textsIn));
};

const readable = Arr.map((literal: Option.Option<Literal>) => Option.toArray(literal));

/** @hime5 msch.test.config-literal.expected */
interface Expected {
  readonly key: readonly (readonly Literal[])[];
  readonly nested: readonly (readonly Literal[])[];
  readonly texts: readonly string[];
}

const expectedOf = (tree: Tree): Expected => ({
  key: pipe(tree, allUnder(ownValue(OUTER)), Arr.map(valueOf), readable),
  nested: pipe(
    tree,
    allUnder((object) => pipe(object, ownValue(OUTER), Arr.flatMap(ownValue(INNER)))),
    Arr.map(valueOf),
    readable,
  ),
  texts: textsIn(tree),
});

oracleProperty({
  id: "msch.workspace.config-literal",
  owns: [
    "src/workspace/config-literal.ts#keyValues",
    "src/workspace/config-literal.ts#literalOf",
    "src/workspace/config-literal.ts#nestedValues",
    "src/workspace/config-literal.ts#stringsIn",
  ],
  law: {
    statement:
      "Whatever a config file writes out, at any depth and with or without parentheses or a type around it, the values of a key are found in the order they are written, the values under two keys are those of the second key inside the first, a value is read back as it is written unless a part of it is only known when the file runs, and every text is found once.",
    authority:
      "libs/msch/src/workspace/config-literal.ts, which reads workspace configs without running them",
    limits:
      "Evaluated on one exported value up to 4 levels deep with up to 3 children each, without repeated or computed keys, spreads and negative numbers.",
  },
  histories: { arbitrary: trees.tree, runs: RUNS, fixedSeeds: FIXED_SEEDS },
  model: expectedOf,
  driver: (tree, observe) =>
    Effect.promise(() => parse("vite.config.ts", `export default ${sourceOf(tree)};`)).pipe(
      Effect.andThen(({ program }) =>
        Effect.sync(() => {
          const texts = pipe(
            stringsIn(program),
            Arr.map(({ text }) => text),
          );
          const nested = nestedValues([OUTER, INNER])(program);
          observe("key", pipe(program, keyValues(OUTER), Arr.map(literalOf), readable));
          observe("nested", pipe(nested, Arr.map(literalOf), readable));
          observe("texts", texts);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_tree, observations, expected): Verdict =>
    combineVerdicts([
      differs("key", "the values of a key", observedAt(observations, "key"), expected.key) ?? pass,
      differs(
        "nested",
        "the values under two keys",
        observedAt(observations, "nested"),
        expected.nested,
      ) ?? pass,
      differs("texts", "the texts", observedAt(observations, "texts"), expected.texts) ?? pass,
    ]),
});
