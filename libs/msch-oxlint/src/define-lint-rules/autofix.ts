import { Array as Arr, Option, pipe } from "effect";
import type { Context, Diagnostic, ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.autofix.single */
const SINGLE = 1;

export type Repair = NonNullable<Diagnostic["fix"]>;

export type RepairOf<Node extends ESTree.Node = ESTree.Node> = (
  context: Context,
  node: Node,
) => Option.Option<Repair>;

/** @hime5 msch.autofix.problem */
export interface Problem {
  readonly node: ESTree.Node;
  readonly message: string;
}

export const reportFixing = (
  context: Context,
  problem: Problem,
  repair: Option.Option<Repair>,
): void => {
  Option.match(repair, {
    onNone: () => {
      context.report({ ...problem });
    },
    onSome: (fix) => {
      context.report({ ...problem, fix });
    },
  });
};

export type NodeOf<Type extends ESTree.Node["type"]> = Extract<
  ESTree.Node,
  { readonly type: Type }
>;

export const nodeOf =
  <Type extends ESTree.Node["type"]>(type: Type) =>
  (node: ESTree.Node | null): Option.Option<NodeOf<Type>> =>
    pipe(
      Option.fromNullishOr(node),
      Option.filter((found): found is NodeOf<Type> => found.type === type),
    );

export const nameOf = (node: ESTree.Node): Option.Option<string> =>
  pipe(
    nodeOf("Identifier")(node),
    Option.map(({ name }) => name),
  );

export const onlyOne = <Item>(items: readonly Item[]): Option.Option<Item> =>
  pipe(
    Arr.head(items),
    Option.filter(() => items.length === SINGLE),
  );

export const settingTrue =
  (name: string): RepairOf =>
  (_context, node) =>
    Option.gen(function* setTrue() {
      const { properties } = yield* nodeOf("ObjectExpression")(node);
      const present = pipe(
        properties,
        Arr.map(nodeOf("Property")),
        Arr.getSomes,
        Arr.filter(({ key }) => Option.contains(nameOf(key), name)),
        Arr.head,
      );
      return Option.match(present, {
        onSome:
          ({ value }): Repair =>
          (fixer) =>
            fixer.replaceText(value, "true"),
        onNone: () =>
          Option.match(Arr.head(properties), {
            onNone: (): Repair => (fixer) => fixer.replaceText(node, `{ ${name}: true }`),
            onSome:
              (first): Repair =>
              (fixer) =>
                fixer.insertTextBefore(first, `${name}: true, `),
          }),
      });
    });

export const removingArgument: RepairOf = (context, node) =>
  Option.gen(function* removeArgument() {
    const call = yield* nodeOf("CallExpression")(node.parent);
    const rest = pipe(
      call.arguments,
      Arr.dropWhile((argument) => argument !== node),
      Arr.drop(SINGLE),
    );
    return Option.match(Arr.head(rest), {
      onNone: (): Repair => (fixer) =>
        fixer.replaceText(call, context.sourceCode.getText(call.callee)),
      onSome:
        (next): Repair =>
        (fixer) =>
          fixer.removeRange([node.start, next.start]),
    });
  });

const outermostCall = (node: ESTree.Node): ESTree.Node =>
  Option.match(nodeOf("CallExpression")(node.parent), {
    onNone: () => node,
    onSome: outermostCall,
  });

export const namingGenerator: RepairOf = (context, node) =>
  Option.gen(function* nameGenerator() {
    const generator = yield* Option.liftPredicate(
      node,
      (found) => found.type === "FunctionExpression" && found.generator,
    );
    const { id } = yield* nodeOf("VariableDeclarator")(outermostCall(generator).parent);
    const tokens = context.sourceCode.getTokens(generator);
    const name = yield* pipe(
      nameOf(id),
      Option.filter(
        (declared) =>
          !pipe(
            tokens,
            Arr.some(({ value }) => value === declared),
          ),
      ),
    );
    const [star, open] = pipe(
      tokens,
      Arr.dropWhile(({ value }) => value !== "*"),
    );
    const from = yield* Option.fromNullishOr(star);
    const until = yield* Option.fromNullishOr(open);
    return (fixer) => fixer.replaceTextRange([from.end, until.start], ` ${name}`);
  });
