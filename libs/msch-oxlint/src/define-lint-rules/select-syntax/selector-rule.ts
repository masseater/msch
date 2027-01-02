import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import type { Context, ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { fixableWith } from "#/define-lint-rules/autofix.ts";
import type { RepairOf } from "#/define-lint-rules/autofix.ts";

/** @hime5 msch.selector-rule.restriction */
export interface Restriction {
  readonly message: string;
  readonly mentions?: readonly string[];
  readonly selectors: readonly string[];
  readonly repair?: RepairOf;
}

/** @hime5 msch.selector-rule.imported-module */
export interface ImportedModule {
  readonly module: string;
  readonly names: readonly string[];
}

/** @hime5 msch.selector-rule.binding */
export type Binding =
  | { readonly kind: "named"; readonly local: string }
  | { readonly kind: "member"; readonly object: string; readonly property: string };

/** @hime5 msch.selector-rule.bound */
export type Bound = Readonly<Record<string, readonly Binding[]>>;

/** @hime5 msch.selector-rule.imported-restriction */
export interface ImportedRestriction {
  readonly message: string;
  readonly imports: readonly ImportedModule[];
  readonly selectors: (bound: Bound) => readonly string[];
  readonly repair?: RepairOf;
}

export const bindingsOf = (bound: Bound, name: string): readonly Binding[] =>
  pipe(
    Rec.get(bound, name),
    Option.getOrElse((): readonly Binding[] => []),
  );

export const matchingAt = (binding: Binding, path: string): string => {
  if (binding.kind === "named") {
    return `[${path}.name="${binding.local}"]`;
  }
  return `[${path}.object.name="${binding.object}"][${path}.property.name="${binding.property}"]`;
};

const importedNameOf = (specifier: ESTree.ImportSpecifier): string => {
  if (specifier.imported.type === "Identifier") {
    return specifier.imported.name;
  }
  return specifier.imported.value;
};

const bindingsFrom = (
  declaration: ESTree.ImportDeclaration,
  wanted: ImportedModule,
): readonly (readonly [string, Binding])[] => {
  if (declaration.importKind === "type" || declaration.source.value !== wanted.module) {
    return [];
  }
  return pipe(
    declaration.specifiers,
    Arr.flatMap((specifier): readonly (readonly [string, Binding])[] => {
      if (specifier.type === "ImportNamespaceSpecifier") {
        return pipe(
          wanted.names,
          Arr.map((name) => [
            name,
            { kind: "member", object: specifier.local.name, property: name } as const,
          ]),
        );
      }
      if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") {
        return [];
      }
      const imported = importedNameOf(specifier);
      if (!Arr.contains(wanted.names, imported)) {
        return [];
      }
      return [[imported, { kind: "named", local: specifier.local.name } as const]];
    }),
  );
};

export const boundOf = (program: ESTree.Program, imports: readonly ImportedModule[]): Bound =>
  pipe(
    program.body,
    Arr.filter((statement) => statement.type === "ImportDeclaration"),
    Arr.flatMap((declaration) =>
      pipe(
        imports,
        Arr.flatMap((wanted) => bindingsFrom(declaration, wanted)),
      ),
    ),
    Arr.groupBy(([name]) => name),
    Rec.map(Arr.map(([, binding]) => binding)),
  );

const visitorsOf = (
  context: Context,
  { message, repair }: Restriction | ImportedRestriction,
  selectors: readonly string[],
): Visitor =>
  pipe(
    Arr.dedupe(selectors),
    Arr.map((selector) => [selector, selector] as const),
    Rec.fromEntries,
    Rec.map(() => (node: ESTree.Node): void => {
      const repaired = pipe(
        Option.fromNullishOr(repair),
        Option.flatMap((repairOf) => repairOf(context, node)),
      );
      context.report(fixableWith({ node, message }, repaired));
    }),
  );

const canMatch = ({ mentions }: Restriction, source: string): boolean =>
  pipe(
    Option.fromNullishOr(mentions),
    Option.match({
      onNone: () => true,
      onSome: Arr.some((word) => Str.includes(word)(source)),
    }),
  );

const namedVisitors = (context: Context, restriction: Restriction): Visitor => {
  if (canMatch(restriction, context.sourceCode.text)) {
    return visitorsOf(context, restriction, restriction.selectors);
  }
  return {};
};

export const selectorRule = (restriction: Restriction | ImportedRestriction): Rule => ({
  meta: { type: "problem", fixable: "code" },
  create: (context): Visitor => {
    if (!("imports" in restriction)) {
      return namedVisitors(context, restriction);
    }
    const bound = boundOf(context.sourceCode.ast, restriction.imports);
    if (Rec.isEmptyRecord(bound)) {
      return {};
    }
    return visitorsOf(context, restriction, restriction.selectors(bound));
  },
});
