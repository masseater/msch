import { Array as Arr, Option, pipe } from "effect";
import type { Context, ESTree } from "vite-plus/lint/plugins";

export type Reference =
  Context["sourceCode"]["scopeManager"]["scopes"][number]["references"][number];

export type Variable = NonNullable<Reference["resolved"]>;

/** @hime5 msch.variable-references.references */
export interface References {
  readonly variableOf: (node: ESTree.Node) => Option.Option<Variable>;
  readonly isGlobal: (node: ESTree.Node) => boolean;
  readonly isOfModule: (node: ESTree.Node) => boolean;
}

/** @hime5 msch.variable-references.scope-types */
const MODULE_SCOPES: readonly string[] = ["global", "module"];

export const referencesIn = ({ sourceCode }: Context): readonly Reference[] =>
  pipe(
    sourceCode.scopeManager.scopes,
    Arr.flatMap((scope) => scope.references),
  );

export const isOfFunction = ({ scope }: Variable): boolean =>
  !Arr.contains(MODULE_SCOPES, scope.type);

const isDefined = ({ resolved }: Reference): boolean =>
  pipe(
    Option.fromNullishOr(resolved),
    Option.exists(({ defs }) => Arr.isReadonlyArrayNonEmpty(defs)),
  );

export const referencesOf = (context: Context): References => {
  const found = new Map<ESTree.Node, Reference>(
    pipe(
      referencesIn(context),
      Arr.map((reference) => [reference.identifier, reference] as const),
    ),
  );
  const at = (node: ESTree.Node): Option.Option<Reference> => Option.fromNullishOr(found.get(node));
  return {
    variableOf: (node) =>
      pipe(
        at(node),
        Option.filter(isDefined),
        Option.flatMap(({ resolved }) => Option.fromNullishOr(resolved)),
      ),
    isGlobal: (node) => Option.exists(at(node), (reference) => !isDefined(reference)),
    isOfModule: (node) =>
      Option.exists(
        at(node),
        (reference) =>
          isDefined(reference) &&
          pipe(
            Option.fromNullishOr(reference.resolved),
            Option.exists(({ scope }) => Arr.contains(MODULE_SCOPES, scope.type)),
          ),
      ),
  };
};
