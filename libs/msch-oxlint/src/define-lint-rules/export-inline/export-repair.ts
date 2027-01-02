import { Array as Arr, Match, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nameOf } from "#/define-lint-rules/autofix.ts";
import type { RepairOf } from "#/define-lint-rules/autofix.ts";

type Statement = ESTree.Program["body"][number];

/** @hime5 msch.export-repair.declared */
interface Declared {
  readonly statement: Statement;
  readonly names: readonly string[];
}

const namesOf = Match.type<Statement>().pipe(
  Match.discriminator("type")("VariableDeclaration", ({ declarations }) =>
    pipe(
      declarations,
      Arr.map(({ id }) => nameOf(id)),
      Option.all,
    ),
  ),
  Match.discriminator("type")(
    "FunctionDeclaration",
    "ClassDeclaration",
    "TSTypeAliasDeclaration",
    "TSInterfaceDeclaration",
    "TSEnumDeclaration",
    ({ id }) =>
      pipe(
        Option.fromNullishOr(id),
        Option.map(({ name }) => [name]),
      ),
  ),
  Match.orElse(() => Option.none()),
);

const declaredBy = (statement: Statement): Option.Option<Declared> =>
  pipe(
    namesOf(statement),
    Option.map((names) => ({ statement, names })),
  );

const exportedAsIs = ({ local, exported }: ESTree.ExportSpecifier): Option.Option<string> =>
  pipe(
    nameOf(local),
    Option.filter((name) => Option.contains(nameOf(exported), name)),
  );

const includesAll = (all: readonly string[], some: readonly string[]): boolean =>
  pipe(
    some,
    Arr.every((name) => Arr.contains(all, name)),
  );

export const exportingAtDeclaration: RepairOf<ESTree.ExportNamedDeclaration> = (context, node) =>
  Option.gen(function* exportAtDeclaration() {
    const names = yield* pipe(node.specifiers, Arr.map(exportedAsIs), Option.all);
    const declarations = pipe(
      context.sourceCode.ast.body,
      Arr.map(declaredBy),
      Arr.getSomes,
      Arr.filter((declared) => includesAll(names, declared.names)),
    );
    const covered = pipe(
      declarations,
      Arr.flatMap((declared) => declared.names),
    );
    yield* Option.liftPredicate(
      node,
      ({ parent }) => parent.type === "Program" && includesAll(covered, names),
    );
    return (fixer) => [
      ...pipe(
        declarations,
        Arr.map(({ statement }) => fixer.insertTextBefore(statement, "export ")),
      ),
      fixer.remove(node),
    ];
  });
