import { toPosix } from "@r_masseater/path-kit";
import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Context, ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

/**
 * Marker for a namespace import, which counts as importing every banned name of a module.
 * @hime5 msch.intent-rule.namespace-import
 */
const NAMESPACE = "*";

/**
 * Marker for a default import, matched against a ban that lists default among its names.
 * @hime5 msch.intent-rule.default-import
 */
const DEFAULT = "default";

/**
 * A module whose imports a lint intent forbids, limited to some names or covering the whole module,
 * optionally sparing type-only imports.
 */
export interface ImportBan {
  readonly module: string;
  readonly names: Option.Option<readonly string[]>;
  readonly typesAllowed: boolean;
}

/**
 * Properties that a lint intent forbids reading on a global object, such as Effect.runPromise or
 * process.argv.
 */
export interface MemberBan {
  readonly object: string;
  readonly properties: readonly string[];
}

/**
 * A coding intent turned into a lint rule: its message, the one file allowed to break it, and the
 * imports and member accesses it forbids.
 */
export interface Intent {
  readonly message: string;
  readonly home: Option.Option<string>;
  readonly imports: readonly ImportBan[];
  readonly members: readonly MemberBan[];
}

/** Name an import specifier brings in, using markers for default and namespace imports. */
const importedName = (specifier: ESTree.ImportDeclarationSpecifier): string => {
  if (specifier.type === "ImportDefaultSpecifier") {
    return DEFAULT;
  }
  if (specifier.type === "ImportNamespaceSpecifier") {
    return NAMESPACE;
  }
  if (specifier.imported.type === "Identifier") {
    return specifier.imported.name;
  }
  return specifier.imported.value;
};

/**
 * Tells whether a specifier is imported only for types, either through the whole declaration or its
 * own type modifier.
 */
const isTypeOnly = (
  node: ESTree.ImportDeclaration,
  specifier: ESTree.ImportDeclarationSpecifier,
): boolean =>
  node.importKind === "type" ||
  (specifier.type === "ImportSpecifier" && specifier.importKind === "type");

/**
 * Tells whether one specifier of an import breaks a ban, letting type-only imports through when the
 * ban allows them.
 */
const isBannedSpecifier =
  (node: ESTree.ImportDeclaration, ban: ImportBan, names: readonly string[]) =>
  (specifier: ESTree.ImportDeclarationSpecifier): boolean =>
    !(ban.typesAllowed && isTypeOnly(node, specifier)) &&
    Arr.contains([NAMESPACE, ...names], importedName(specifier));

/**
 * Nodes to report when a ban covers a module completely, which is nothing for an allowed type-only
 * import.
 */
const wholeImport = (node: ESTree.ImportDeclaration, ban: ImportBan): readonly ESTree.Node[] => {
  if (ban.typesAllowed && node.importKind === "type") {
    return [];
  }
  return [node];
};

/** Finds the nodes of an import declaration that break one import ban. */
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

/**
 * Reads the property name a member expression accesses, for dot and string-literal access, when it
 * is static.
 */
const propertyOf = (node: ESTree.MemberExpression): Option.Option<string> => {
  if (!node.computed && node.property.type === "Identifier") {
    return Option.some(node.property.name);
  }
  if (node.property.type === "Literal" && typeof node.property.value === "string") {
    return Option.some(node.property.value);
  }
  return Option.none();
};

/** Tells whether a member expression reads a forbidden property on the object a ban names. */
const isBannedMember =
  (node: ESTree.MemberExpression) =>
  (ban: MemberBan): boolean =>
    node.object.type === "Identifier" &&
    node.object.name === ban.object &&
    pipe(
      propertyOf(node),
      Option.exists((property) => Arr.contains(ban.properties, property)),
    );

/** Reports every part of an import declaration that breaks one of the intent's import bans. */
const reportImports = (context: Context, intent: Intent, node: ESTree.ImportDeclaration): void => {
  const banned = pipe(intent.imports, Arr.flatMap(bannedIn(node)));
  for (const found of banned) {
    context.report({ node: found, message: intent.message });
  }
};

/**
 * Tells whether a file is the one place an intent lets its banned API be used, such as the module
 * wrapping it.
 */
const isHome = (intent: Intent, filename: string): boolean =>
  Option.exists(intent.home, (home) => Str.endsWith(home)(toPosix(filename)));

/**
 * Builds the lint rule that reports an intent's banned imports and member accesses everywhere but
 * its home file.
 */
export const ruleOf = (intent: Intent): Rule => ({
  meta: { type: "problem" },
  create: (context): Visitor => {
    if (isHome(intent, context.filename)) {
      return {};
    }
    return {
      ImportDeclaration: (node): void => {
        reportImports(context, intent, node);
      },
      MemberExpression: (node): void => {
        if (pipe(intent.members, Arr.some(isBannedMember(node)))) {
          context.report({ node, message: intent.message });
        }
      },
    };
  },
});
