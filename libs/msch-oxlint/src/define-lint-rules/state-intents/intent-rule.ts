import { importedName, memberSegmentOf } from "@r_masseater/msch-workspace/read-estree";
import { toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Context, Diagnostic, ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { fixableWith } from "#/define-lint-rules/autofix.ts";

import type { ImportRepair } from "./import-repair.ts";

/** @hime5 msch.intent-rule.namespace-import */
const NAMESPACE = "*";

/** @hime5 msch.intent-rule.import-ban */
export interface ImportBan {
  readonly module: string;
  readonly names: Option.Option<readonly string[]>;
  readonly typesAllowed: boolean;
}

/** @hime5 msch.intent-rule.member-ban */
export interface MemberBan {
  readonly object: string;
  readonly properties: readonly string[];
}

/** @hime5 msch.intent-rule.intent */
export interface Intent {
  readonly message: string;
  readonly home: Option.Option<string>;
  readonly imports: readonly ImportBan[];
  readonly members: readonly MemberBan[];
  readonly repair?: ImportRepair;
}

const isTypeOnly = (
  node: ESTree.ImportDeclaration,
  specifier: ESTree.ImportDeclarationSpecifier,
): boolean =>
  node.importKind === "type" ||
  (specifier.type === "ImportSpecifier" && specifier.importKind === "type");

const isBannedSpecifier =
  (node: ESTree.ImportDeclaration, ban: ImportBan, names: readonly string[]) =>
  (specifier: ESTree.ImportDeclarationSpecifier): boolean =>
    !(ban.typesAllowed && isTypeOnly(node, specifier)) &&
    Arr.contains([NAMESPACE, ...names], importedName(specifier));

const wholeImport = (node: ESTree.ImportDeclaration, ban: ImportBan): readonly ESTree.Node[] => {
  if (ban.typesAllowed && node.importKind === "type") {
    return [];
  }
  return [node];
};

const bannedIn =
  (node: ESTree.ImportDeclaration) =>
  (ban: ImportBan): readonly ESTree.Node[] => {
    if (node.source.value !== ban.module) {
      return [];
    }
    return Option.match(ban.names, {
      onNone: () => wholeImport(node, ban),
      onSome: (names): readonly ESTree.Node[] =>
        pipe(node.specifiers, Arr.filter(isBannedSpecifier(node, ban, names))),
    });
  };

const isBannedMember =
  (node: ESTree.MemberExpression) =>
  (ban: MemberBan): boolean =>
    node.object.type === "Identifier" &&
    node.object.name === ban.object &&
    pipe(
      memberSegmentOf(node),
      Option.exists((property) => Arr.contains(ban.properties, property)),
    );

const bannedImports = (
  context: Context,
  intent: Intent,
  node: ESTree.ImportDeclaration,
): readonly Diagnostic[] =>
  pipe(
    intent.imports,
    Arr.flatMap(bannedIn(node)),
    Arr.map((found) => {
      const repair = pipe(
        Option.fromNullishOr(intent.repair),
        Option.flatMap((repairOf) => repairOf(context, node)),
      );
      return fixableWith({ node: found, message: intent.message }, repair);
    }),
  );

const isHome = (intent: Intent, filename: string): boolean =>
  Option.exists(intent.home, (home) => Str.endsWith(home)(toPosix(filename)));

export const ruleOf = (intent: Intent): Rule => ({
  meta: { type: "problem", fixable: "code" },
  create: (context): Visitor => {
    if (isHome(intent, context.filename)) {
      return {};
    }
    return {
      ImportDeclaration: (node): void => {
        for (const found of bannedImports(context, intent, node)) {
          context.report(found);
        }
      },
      MemberExpression: (node): void => {
        if (pipe(intent.members, Arr.some(isBannedMember(node)))) {
          context.report({ node, message: intent.message });
        }
      },
    };
  },
});
