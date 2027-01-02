import { memberSegmentOf, unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nameOf, nodeOf } from "#/define-lint-rules/autofix.ts";
import type { FunctionNode } from "#/define-lint-rules/body-nodes.ts";
import { isEffectRun, memberOf } from "#/define-lint-rules/recovery-call.ts";

/** @hime5 msch.returned-gen.pipe-method */
const PIPE = "pipe";

/** @hime5 msch.returned-gen.returned-gen */
export interface ReturnedGen {
  readonly name: string;
  readonly node: FunctionNode;
  readonly statement: Option.Option<ESTree.ReturnStatement>;
  readonly gen: ESTree.CallExpression;
  readonly steps: readonly ESTree.Argument[];
}

type Piped = Pick<ReturnedGen, "gen" | "steps">;

const genIn = (node: ESTree.Node): Option.Option<Piped> =>
  pipe(
    nodeOf("CallExpression")(unwrapExpression(node)),
    Option.flatMap((call): Option.Option<Piped> => {
      const { callee } = call;
      if (pipe(memberOf(["Effect"])(callee), Option.contains("gen"))) {
        return Option.some({ gen: call, steps: [] });
      }
      if (callee.type !== "MemberExpression" || !Option.contains(memberSegmentOf(callee), PIPE)) {
        return Option.none();
      }
      if (pipe(call.arguments, Arr.some(isEffectRun))) {
        return Option.none();
      }
      return pipe(
        genIn(callee.object),
        Option.map(({ gen, steps }) => ({ gen, steps: [...steps, ...call.arguments] })),
      );
    }),
  );

const lastStatement = (body: ESTree.Node): Option.Option<ESTree.ReturnStatement> =>
  pipe(
    nodeOf("BlockStatement")(body),
    Option.flatMap((block) => Arr.last(block.body)),
    Option.flatMap(nodeOf("ReturnStatement")),
  );

/** @hime5 msch.returned-gen.nesting */
const NESTING: readonly ESTree.Node["type"][] = ["BlockStatement", "ReturnStatement"];

const isBodyOf = (parent: ESTree.Node, node: ESTree.Node): boolean =>
  (parent.type === "ArrowFunctionExpression" ||
    parent.type === "FunctionDeclaration" ||
    parent.type === "FunctionExpression") &&
  parent.body === node;

const isWrapped = (parent: ESTree.Node, node: ESTree.Node): boolean =>
  parent !== node && unwrapExpression(parent) === unwrapExpression(node);

const ownName = (node: ESTree.Node): Option.Option<string> => {
  if (node.type !== "FunctionDeclaration" && node.type !== "FunctionExpression") {
    return Option.none();
  }
  return pipe(
    Option.fromNullOr(node.id),
    Option.map(({ name }) => name),
  );
};

const nameFrom = (
  parent: ESTree.Node,
  node: ESTree.Node,
  nameAbove: (found: ESTree.Node) => Option.Option<string>,
): Option.Option<string> => {
  if (parent.type === "VariableDeclarator") {
    return nameOf(parent.id);
  }
  if (
    parent.type === "Property" ||
    parent.type === "PropertyDefinition" ||
    parent.type === "MethodDefinition"
  ) {
    return pipe(
      nameOf(parent.key),
      Option.filter(() => !parent.computed),
    );
  }
  if (Arr.contains(NESTING, parent.type) || isBodyOf(parent, node) || isWrapped(parent, node)) {
    return nameAbove(parent);
  }
  return Option.none();
};

export const givenName = (node: ESTree.Node): Option.Option<string> =>
  pipe(
    ownName(node),
    Option.orElse(() =>
      pipe(
        Option.fromNullishOr(node.parent),
        Option.flatMap((parent) => nameFrom(parent, node, givenName)),
      ),
    ),
  );

export const returnedGen = (node: FunctionNode): Option.Option<ReturnedGen> =>
  Option.gen(function* findReturnedGen() {
    if (node.generator || node.async) {
      return yield* Option.none();
    }
    const body = yield* Option.fromNullishOr(node.body);
    const statement = lastStatement(body);
    const returned = yield* Option.match(statement, {
      onNone: () => Option.some<ESTree.Node>(body),
      onSome: ({ argument }) => Option.fromNullishOr<ESTree.Node | null>(argument),
    });
    const { gen, steps } = yield* genIn(returned);
    return { name: yield* givenName(node), node, statement, gen, steps };
  });
