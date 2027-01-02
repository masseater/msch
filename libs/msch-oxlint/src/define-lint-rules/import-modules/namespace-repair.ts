import { Array as Arr, Option, pipe } from "effect";
import type { Context, ESTree } from "vite-plus/lint/plugins";

import { nameOf, nodeOf } from "#/define-lint-rules/autofix.ts";
import type { RepairOf } from "#/define-lint-rules/autofix.ts";

/** @hime5 msch.namespace-repair.member */
interface Member {
  readonly node: ESTree.Node;
  readonly name: string;
}

const memberAt = ({ parent }: ESTree.Node): Option.Option<Member> =>
  pipe(
    nodeOf("MemberExpression")(parent),
    Option.filter(({ computed }) => !computed),
    Option.map(({ property }): ESTree.Node => property),
    Option.orElse(() =>
      pipe(
        nodeOf("TSQualifiedName")(parent),
        Option.map(({ right }): ESTree.Node => right),
      ),
    ),
    Option.flatMap(nameOf),
    Option.flatMap((name) =>
      pipe(
        Option.fromNullishOr(parent),
        Option.map((node) => ({ node, name })),
      ),
    ),
  );

const namesIn = ({ sourceCode }: Context): readonly string[] =>
  pipe(
    sourceCode.scopeManager.scopes,
    Arr.flatMap(({ variables, through }) => [
      ...pipe(
        variables,
        Arr.map(({ name }) => name),
      ),
      ...pipe(
        through,
        Arr.map(({ identifier }) => identifier.name),
      ),
    ]),
  );

export const namingMembers: RepairOf<ESTree.ImportNamespaceSpecifier> = (context, specifier) =>
  Option.gen(function* nameMembers() {
    const members = yield* pipe(
      context.sourceCode.getDeclaredVariables(specifier),
      Arr.flatMap(({ references }) => references),
      Arr.map(({ identifier }) => memberAt(identifier)),
      Option.all,
    );
    const names = pipe(
      members,
      Arr.map(({ name }) => name),
      Arr.dedupe,
    );
    yield* Option.liftPredicate(
      names,
      (wanted) =>
        Arr.isReadonlyArrayNonEmpty(wanted) &&
        Arr.isReadonlyArrayEmpty(Arr.intersection(wanted, namesIn(context))),
    );
    return (fixer) => [
      fixer.replaceText(specifier, `{ ${Arr.join(names, ", ")} }`),
      ...pipe(
        members,
        Arr.map(({ node, name }) => fixer.replaceText(node, name)),
      ),
    ];
  });
