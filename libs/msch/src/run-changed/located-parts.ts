import { isWrapper } from "@r_masseater/msch-workspace/workspace";
import { trimSlashes } from "@r_masseater/quinvaro";
import { Array as Arr, Match, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import { basename, dirname, normalize } from "pathe";
import type { ESTree } from "rolldown/utils";

/** @hime5 msch.located-parts.path-separator */
const SEPARATOR = "/";

/** @hime5 msch.located-parts.text-separator */
const NO_SEPARATOR = "";

/** @hime5 msch.located-parts.start */
const START = 0;

/** @hime5 msch.located-parts.open-parts-kept */
const OPEN_PARTS_KEPT = 1;

/** @hime5 msch.located-parts.joining-calls */
const JOINING: ReadonlySet<string> = new Set(["join", "resolve"]);

/** @hime5 msch.located-parts.passing-calls */
const PASSING: ReadonlySet<string> = new Set([
  "fileURLToPath",
  "fromFileUrl",
  "normalize",
  "pathToFileURL",
  "toFileUrl",
]);

/** @hime5 msch.located-parts.passing-properties */
const PASSING_PROPERTIES: ReadonlySet<string> = new Set(["href", "pathname"]);

/** @hime5 msch.located-parts.dot-segments */
const DOT_SEGMENTS: ReadonlySet<string> = new Set([".", ".."]);

/** @hime5 msch.located-parts.part */
export type Part =
  | { readonly kind: "plain"; readonly text: string }
  | { readonly kind: "located"; readonly text: string }
  | { readonly kind: "open-plain"; readonly text: string }
  | { readonly kind: "open-located"; readonly text: string };

export const isLocatedPart = (part: Part): boolean =>
  part.kind === "located" || part.kind === "open-located";

const isOpenPart = (part: Part): boolean =>
  part.kind === "open-plain" || part.kind === "open-located";

const makePart = (isLocated: boolean, isOpen: boolean, text: string): Part => {
  if (isOpen) {
    if (isLocated) {
      return { kind: "open-located", text };
    }
    return { kind: "open-plain", text };
  }
  if (isLocated) {
    return { kind: "located", text };
  }
  return { kind: "plain", text };
};

/** @hime5 msch.located-parts.scope */
export interface Scope {
  readonly file: string;
  readonly constants: Readonly<Record<string, Part>>;
}

/** @hime5 msch.located-parts.read */
type Read = (node: ESTree.Node) => Part;

type Evaluated = Extract<
  ESTree.Node,
  {
    readonly type:
      | "AwaitExpression"
      | "BinaryExpression"
      | "CallExpression"
      | "Identifier"
      | "Literal"
      | "MemberExpression"
      | "NewExpression"
      | "TemplateLiteral"
      | "YieldExpression";
  }
>;

/** @hime5 msch.located-parts.evaluated-set */
const EVALUATED_TYPES: ReadonlySet<string> = new Set<Evaluated["type"]>([
  "AwaitExpression",
  "BinaryExpression",
  "CallExpression",
  "Identifier",
  "Literal",
  "MemberExpression",
  "NewExpression",
  "TemplateLiteral",
  "YieldExpression",
]);

const isEvaluated = (node: ESTree.Node): node is Evaluated => EVALUATED_TYPES.has(node.type);

/** @hime5 msch.located-parts.unknown */
const UNKNOWN: Part = { kind: "open-plain", text: "" };

const plain = (text: string): Part => ({ kind: "plain", text });

const located = (text: string): Part => ({ kind: "located", text });

const directoryIn = (text: string): string => {
  if (Str.endsWith(SEPARATOR)(text)) {
    return text;
  }
  return Str.concat(dirname(text), SEPARATOR);
};

const baseOf = (part: Part): Part => ({ ...part, text: directoryIn(normalize(part.text)) });

const normalized = (part: Part): Part => ({ ...part, text: normalize(part.text) });

const parentOf = (part: Part): Part => {
  if (isOpenPart(part)) {
    return makePart(isLocatedPart(part), !isLocatedPart(part), part.text);
  }
  return { ...part, text: dirname(trimSlashes({ trailing: true })(normalize(part.text))) };
};

const urlOf = (part: Part): Part => {
  if (DOT_SEGMENTS.has(basename(part.text))) {
    return { ...part, text: Str.concat(part.text, SEPARATOR) };
  }
  return part;
};

const textOf = (parts: readonly Part[], separator: string): string =>
  pipe(
    parts,
    Arr.map(({ text }) => text),
    Arr.join(separator),
  );

const joined = (parts: readonly Part[], separator: string): Part => {
  const from = pipe(
    parts,
    Arr.findLastIndex(isLocatedPart),
    Option.getOrElse(() => START),
  );
  const [closed, open] = pipe(
    Arr.drop(parts, from),
    Arr.span((part) => !isOpenPart(part)),
  );
  const kept = [...closed, ...Arr.take(open, OPEN_PARTS_KEPT)];
  const text = textOf(kept, separator);
  const isLocated = pipe(kept, Arr.some(isLocatedPart));
  if (Arr.isReadonlyArrayNonEmpty(open)) {
    return makePart(isLocated, true, directoryIn(text));
  }
  return makePart(isLocated, false, text);
};

const literalPart = (value: unknown): Part =>
  pipe(
    Option.liftPredicate(value, Predicate.isString),
    Option.match({ onNone: () => UNKNOWN, onSome: plain }),
  );

const templatePart = ({ quasis, expressions }: ESTree.TemplateLiteral, read: Read): Part => {
  const parts = pipe(
    quasis,
    Arr.flatMap(({ value }, index) => [
      literalPart(value.cooked),
      ...pipe(Arr.get(expressions, index), Option.map(read), Option.toArray),
    ]),
  );
  return joined(parts, NO_SEPARATOR);
};

const ownPart = (name: string, file: string): Part => {
  if (name === "dirname") {
    return located(dirname(file));
  }
  if (name === "filename" || name === "url") {
    return located(file);
  }
  return UNKNOWN;
};

const memberPart = (member: ESTree.MemberExpression, file: string, read: Read): Part => {
  const { object, property } = member;
  if (member.computed || property.type !== "Identifier") {
    return UNKNOWN;
  }
  if (object.type === "MetaProperty") {
    return ownPart(property.name, file);
  }
  if (PASSING_PROPERTIES.has(property.name)) {
    return read(object);
  }
  return UNKNOWN;
};

const calleeName = (callee: ESTree.Expression): string => {
  if (callee.type === "Identifier") {
    return callee.name;
  }
  if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
    return callee.property.name;
  }
  return "";
};

const urlPart = ({ callee, arguments: given }: ESTree.NewExpression, read: Read): Part => {
  if (calleeName(callee) !== "URL") {
    return UNKNOWN;
  }
  const [target = UNKNOWN, base = plain("")] = pipe(given, Arr.map(read));
  return pipe(joined([baseOf(base), target], NO_SEPARATOR), urlOf);
};

const firstPart = (given: readonly ESTree.Argument[], read: Read): Part =>
  pipe(Arr.head(given), Option.match({ onNone: () => UNKNOWN, onSome: read }));

const callPart = ({ callee, arguments: given }: ESTree.CallExpression, read: Read): Part => {
  const name = calleeName(callee);
  if (JOINING.has(name)) {
    const parts = pipe(given, Arr.map(read));
    return normalized(joined(parts, SEPARATOR));
  }
  if (name === "dirname") {
    return parentOf(firstPart(given, read));
  }
  if (PASSING.has(name)) {
    return firstPart(given, read);
  }
  return UNKNOWN;
};

const sumPart = (sum: ESTree.BinaryExpression | ESTree.PrivateInExpression, read: Read): Part => {
  if (sum.operator === "+") {
    return joined([read(sum.left), read(sum.right)], NO_SEPARATOR);
  }
  return UNKNOWN;
};

export const partOf =
  (scope: Scope): Read =>
  (node) => {
    if (isWrapper(node)) {
      return partOf(scope)(node.expression);
    }
    if (!isEvaluated(node)) {
      return UNKNOWN;
    }
    const read = partOf(scope);
    return Match.value(node).pipe(
      Match.discriminatorsExhaustive("type")({
        Literal: ({ value }) => literalPart(value),
        TemplateLiteral: (template) => templatePart(template, read),
        BinaryExpression: (sum) => sumPart(sum, read),
        MemberExpression: (member) => memberPart(member, scope.file, read),
        NewExpression: (created) => urlPart(created, read),
        CallExpression: (call) => callPart(call, read),
        AwaitExpression: ({ argument }) => read(argument),
        YieldExpression: ({ argument }) => firstPart(Arr.fromNullishOr(argument), read),
        Identifier: ({ name }) => Option.getOrElse(Rec.get(scope.constants, name), () => UNKNOWN),
      }),
    );
  };

export const withConstant = (scope: Scope, { id, init }: ESTree.VariableDeclarator): Scope => {
  if (id.type !== "Identifier") {
    return scope;
  }
  const part = pipe(
    Option.fromNullishOr(init),
    Option.match({ onNone: () => UNKNOWN, onSome: partOf(scope) }),
  );
  return { ...scope, constants: Rec.set(scope.constants, id.name, part) };
};
