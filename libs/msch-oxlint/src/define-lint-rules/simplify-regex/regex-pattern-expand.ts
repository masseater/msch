import type { AST } from "@eslint-community/regexpp";
import { Array as Arr, Option, Predicate, pipe } from "effect";

/** @hime5 msch.regex-pattern-expand.nothing */
const NOTHING = 0;

/** @hime5 msch.regex-pattern-expand.alone */
const ALONE = 1;

/** @hime5 msch.regex-pattern-expand.step */
const STEP = 1;

/** @hime5 msch.regex-pattern-expand.max-finite-repeat */
const MAX_FINITE_REPEAT = 3;

/** @hime5 msch.regex-pattern-expand.element-expander */
type ElementExpander = (node: AST.Element, limit: number) => Option.Option<readonly string[]>;

export const singleSequenceOf = (pattern: AST.Pattern): Option.Option<readonly AST.Element[]> => {
  if (pattern.alternatives.length !== ALONE) {
    return Option.none();
  }
  return pipe(
    Arr.head(pattern.alternatives),
    Option.map((alternative) => alternative.elements),
  );
};

const combineProducts = (
  left: readonly string[],
  right: readonly string[],
  limit: number,
): Option.Option<readonly string[]> => {
  if (left.length * right.length > limit) {
    return Option.none();
  }
  return Option.some(
    pipe(
      left,
      Arr.flatMap((prefix) =>
        pipe(
          right,
          Arr.map((suffix) => `${prefix}${suffix}`),
        ),
      ),
    ),
  );
};

const stepQuantifier = (
  state: {
    readonly count: number;
    readonly current: readonly string[];
    readonly results: readonly string[];
  },
  params: {
    readonly unit: readonly string[];
    readonly min: number;
    readonly max: number;
    readonly limit: number;
  },
): Option.Option<readonly string[]> => {
  let { results } = state;
  if (state.count >= params.min) {
    results = [...results, ...state.current];
  }
  if (results.length > params.limit) {
    return Option.none();
  }
  if (state.count >= params.max) {
    return Option.some(results);
  }
  return Option.flatMap(combineProducts(state.current, params.unit, params.limit), (next) =>
    stepQuantifier({ count: state.count + STEP, current: next, results }, params),
  );
};

const expandQuantifier = (
  node: AST.Quantifier,
  limit: number,
  expand: ElementExpander,
): Option.Option<readonly string[]> => {
  if (node.max > MAX_FINITE_REPEAT) {
    return Option.none();
  }
  return Option.flatMap(expand(node.element, limit), (unit) =>
    stepQuantifier(
      { count: NOTHING, current: [""], results: [] },
      { unit, min: node.min, max: node.max, limit },
    ),
  );
};

const expandCharClass = (
  node: AST.CharacterClass,
  limit: number,
): Option.Option<readonly string[]> => {
  if (node.negate || node.elements.length > limit) {
    return Option.none();
  }
  const chars: string[] = [];
  for (const item of node.elements) {
    if (item.type !== "Character") {
      return Option.none();
    }
    chars.push(String.fromCodePoint(item.value));
  }
  return Option.some(chars);
};

const expandSequence = (
  items: readonly AST.Element[],
  limit: number,
  expand: ElementExpander,
): Option.Option<readonly string[]> => {
  let acc: readonly string[] = [""];
  for (const item of items) {
    const part = expand(item, limit);
    if (Option.isNone(part)) {
      return Option.none();
    }
    const combined = combineProducts(acc, part.value, limit);
    if (Option.isNone(combined)) {
      return Option.none();
    }
    acc = combined.value;
  }
  return Option.some(acc);
};

const expandAlternatives = (
  alternatives: readonly AST.Alternative[],
  limit: number,
  expand: ElementExpander,
): Option.Option<readonly string[]> => {
  const expanded: string[] = [];
  for (const branch of alternatives) {
    const part = expandSequence(branch.elements, limit, expand);
    if (Option.isNone(part) || expanded.length + part.value.length > limit) {
      return Option.none();
    }
    expanded.push(...part.value);
  }
  return Option.some(expanded);
};

const expandGroupElement = (
  node: AST.Element,
  limit: number,
  expand: ElementExpander,
): Option.Option<readonly string[]> => {
  if (node.type === "CapturingGroup") {
    return expandAlternatives(node.alternatives, limit, expand);
  }
  if (node.type === "Group" && Predicate.isNull(node.modifiers)) {
    return expandAlternatives(node.alternatives, limit, expand);
  }
  return Option.none();
};

const expandElement = (node: AST.Element, limit: number): Option.Option<readonly string[]> => {
  if (node.type === "Character") {
    return Option.some([String.fromCodePoint(node.value)]);
  }
  if (node.type === "CharacterClass") {
    return expandCharClass(node, limit);
  }
  if (node.type === "Quantifier") {
    return expandQuantifier(node, limit, expandElement);
  }
  return expandGroupElement(node, limit, expandElement);
};

export const expandElements = (
  items: readonly AST.Element[],
  limit: number,
): Option.Option<readonly string[]> => expandSequence(items, limit, expandElement);
