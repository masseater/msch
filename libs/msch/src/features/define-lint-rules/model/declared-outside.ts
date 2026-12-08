import { Array as Arr, Option, pipe } from "effect";
import { SymbolFlags } from "tsrs/sync";
import type { NodeHandle, Project, Symbol as TypeSymbol } from "tsrs/sync";

/**
 * Where a symbol is declared: in the project itself, in an installed package, or in the built-in
 * library.
 */
export type Origin = "own" | "package" | "builtin";

/**
 * Per-symbol cache of where each symbol is declared, since rules ask repeatedly about the same
 * symbols.
 * @hime5 msch.declared-outside.origins-cache
 */
const origins = new WeakMap<TypeSymbol, Origin>();

/**
 * Per-project cache of the built-in readonly counterpart found for each type name.
 * @hime5 msch.declared-outside.readonly-forms-cache
 */
const readonlyForms = new WeakMap<Project, Map<string, Option.Option<string>>>();

/** Classifies a declaration by the metadata of its file as built-in library or external package. */
const fileOrigin = (project: Project, handle: NodeHandle): Option.Option<Origin> =>
  pipe(
    Option.fromNullishOr(project.program.getSourceFileMetadataByPath(handle.path)),
    Option.flatMap(({ isDefaultLibrary, isFromExternalLibrary }): Option.Option<Origin> => {
      if (isDefaultLibrary) {
        return Option.some("builtin");
      }
      if (isFromExternalLibrary) {
        return Option.some("package");
      }
      return Option.none();
    }),
  );

/**
 * Classifies one declaration, treating any declaration file as a package and everything else as the
 * project's own.
 */
const declarationOrigin =
  (project: Project) =>
  (handle: NodeHandle): Origin =>
    pipe(
      fileOrigin(project, handle),
      Option.orElse(() =>
        pipe(
          Option.fromNullishOr(handle.resolve(project)),
          Option.filter((node) => node.getSourceFile().isDeclarationFile),
          Option.as<Origin>("package"),
        ),
      ),
      Option.getOrElse((): Origin => "own"),
    );

/**
 * Classifies a symbol as built-in, package or own, letting built-in win over package across its
 * declarations.
 */
export const originOf =
  (project: Project) =>
  (symbol: TypeSymbol): Origin =>
    origins.getOrInsertComputed(symbol, () => {
      const found = pipe(symbol.declarations, Arr.map(declarationOrigin(project)));
      if (Arr.contains(found, "builtin")) {
        return "builtin";
      }
      if (Arr.contains(found, "package")) {
        return "package";
      }
      return "own";
    });

/** Resolves a type name and keeps it only when the built-in library declares it. */
const builtinNamed =
  (project: Project) =>
  (name: string): Option.Option<string> =>
    pipe(
      Option.fromNullishOr(project.checker.resolveName(name, SymbolFlags.Type)),
      Option.filter((symbol) => originOf(project)(symbol) === "builtin"),
      Option.as(name),
    );

/**
 * Finds the built-in readonly counterpart of a type name, such as ReadonlyArray or ReadonlyMap, if
 * one exists.
 */
export const readonlyFormOf =
  (project: Project) =>
  (name: string): Option.Option<string> =>
    readonlyForms
      .getOrInsertComputed(project, () => new Map<string, Option.Option<string>>())
      .getOrInsertComputed(name, () =>
        pipe([`Readonly${name}`, `${name}ReadOnly`], Arr.findFirst(builtinNamed(project))),
      );
