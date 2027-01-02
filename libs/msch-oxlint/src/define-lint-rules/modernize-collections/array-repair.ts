import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nameOf, nodeOf, onlyOne } from "#/define-lint-rules/autofix.ts";
import type { RepairOf } from "#/define-lint-rules/autofix.ts";

/** @hime5 msch.array-repair.pushed */
interface Pushed {
  readonly target: string;
  readonly item: string;
}

const siblingsOf = ({ parent }: ESTree.Node): readonly ESTree.Node[] =>
  pipe(
    nodeOf("Program")(parent),
    Option.map(({ body }): readonly ESTree.Node[] => body),
    Option.orElse(() =>
      pipe(
        nodeOf("BlockStatement")(parent),
        Option.map(({ body }): readonly ESTree.Node[] => body),
      ),
    ),
    Option.getOrElse(() => []),
  );

const previousOf = (node: ESTree.Node): Option.Option<ESTree.Node> =>
  pipe(
    siblingsOf(node),
    Arr.takeWhile((sibling) => sibling !== node),
    Arr.last,
  );

const soleDeclarator = (node: ESTree.Node): Option.Option<ESTree.VariableDeclarator> =>
  pipe(
    nodeOf("VariableDeclaration")(node),
    Option.flatMap(({ declarations }) => onlyOne(declarations)),
  );

const bodyStatement = (body: ESTree.Statement): Option.Option<ESTree.Node> =>
  Option.match(nodeOf("BlockStatement")(body), {
    onNone: () => Option.some(body),
    onSome: (block) => onlyOne<ESTree.Node>(block.body),
  });

const pushedIn = (loop: ESTree.ForOfStatement): Option.Option<Pushed> =>
  Option.gen(function* pushed() {
    const statement = yield* bodyStatement(loop.body);
    const { expression } = yield* nodeOf("ExpressionStatement")(statement);
    const call = yield* nodeOf("CallExpression")(expression);
    const callee = yield* nodeOf("MemberExpression")(call.callee);
    const argument = yield* onlyOne(call.arguments);
    return { target: yield* nameOf(callee.object), item: yield* nameOf(argument) };
  });

const isEmptyArray = (node: ESTree.Node): boolean =>
  pipe(
    nodeOf("ArrayExpression")(node),
    Option.exists(({ elements }) => Arr.isReadonlyArrayEmpty(elements)),
  );

export const collectingAtOnce: RepairOf<ESTree.ForOfStatement> = (context, loop) =>
  Option.gen(function* collectAtOnce() {
    const pushed = yield* pushedIn(loop);
    const collected = yield* pipe(previousOf(loop), Option.flatMap(soleDeclarator));
    const item = yield* soleDeclarator(loop.left);
    const empty = yield* pipe(Option.fromNullishOr(collected.init), Option.filter(isEmptyArray));
    yield* Option.liftPredicate(
      pushed,
      (names) =>
        Option.contains(nameOf(collected.id), names.target) &&
        Option.contains(nameOf(item.id), names.item) &&
        Arr.isReadonlyArrayEmpty(context.sourceCode.getCommentsInside(loop)),
    );
    const iterable = context.sourceCode.getText(loop.right);
    return (fixer) =>
      fixer.replaceTextRange([empty.start, loop.end], `await Array.fromAsync(${iterable});`);
  });
