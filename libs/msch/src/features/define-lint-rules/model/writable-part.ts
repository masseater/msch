import { Array as Arr, Option, String as Str, pipe } from "effect";
import type { Checker, Project, Symbol as TypeSymbol, Type } from "tsrs/sync";

import { originOf, readonlyFormOf } from "./declared-outside.ts";
import type { Origin } from "./declared-outside.ts";

/**
 * How a found part can be changed: a mutable array or tuple, a writable property, a writable index
 * signature, or a builtin form that has a readonly counterpart.
 */
export type Mutability =
  | { readonly kind: "array" }
  | { readonly kind: "tuple" }
  | { readonly kind: "property" }
  | { readonly kind: "index" }
  | { readonly kind: "form"; readonly name: string; readonly readonlyName: string };

/**
 * Where inside a type something can be mutated, given as the property path from the outer type, and
 * in which way.
 */
export interface WritablePart {
  readonly path: readonly string[];
  readonly mutability: Mutability;
}

/** Result of searching a type for something mutable, empty when everything is readonly. */
type Found = Option.Option<WritablePart>;

/**
 * State shared by one walk over a type: the project and the recursive lookup that skips types
 * already visited.
 */
interface Search {
  readonly project: Project;
  readonly partOf: (type: Type) => Found;
}

/**
 * Path segment that stands for the elements of an array, tuple or index signature.
 * @hime5 msch.writable-part.element
 */
export const ELEMENT = "[]";

/**
 * Symbol name of the mutable array type, as opposed to ReadonlyArray.
 * @hime5 msch.writable-part.mutable-array
 */
const MUTABLE_ARRAY = "Array";

/**
 * Escaped-name prefix of private class fields, which are never reported as writable.
 * @hime5 msch.writable-part.private-name
 */
const PRIVATE_NAME = "__#";

/**
 * Escaped-name prefix of symbol-keyed properties, which have no string path.
 * @hime5 msch.writable-part.symbol-name
 */
const SYMBOL_NAME = "__@";

/** Reports a mutable spot at the current position, with an empty path. */
const here = (mutability: Mutability): Found => Option.some({ path: [], mutability });

/** Prefixes a found part's path with the segment it was reached through. */
const under =
  (segment: string) =>
  (part: WritablePart): WritablePart => ({ ...part, path: [segment, ...part.path] });

/** Returns the first mutable spot found among several types. */
const firstPart = (search: Search, types: readonly Type[]): Found =>
  pipe(types, Arr.findFirst(search.partOf));

/** Reports a builtin type as mutable when a readonly counterpart of it exists. */
const formOf =
  (project: Project) =>
  (name: string): Found =>
    pipe(
      readonlyFormOf(project)(name),
      Option.flatMap((readonlyName) => here({ kind: "form", name, readonlyName })),
    );

/**
 * Tells whether an alias comes from a package or is a builtin alias without type arguments, so its
 * inside is not searched.
 */
const isOpaqueAlias = (project: Project, type: Type): boolean =>
  pipe(
    Option.fromNullishOr(type.getAliasSymbol()),
    Option.exists((alias) => {
      const origin = originOf(project)(alias);
      return (
        origin === "package" ||
        (origin === "builtin" && Arr.isReadonlyArrayEmpty(type.getAliasTypeArguments()))
      );
    }),
  );

/** Tells whether a type is a class or interface, directly or through a type reference. */
const isNamed = (type: Type): boolean =>
  type.isClassOrInterface() || (type.isTypeReference() && type.getTarget().isClassOrInterface());

/**
 * Decides types declared outside the project: package types count as fine, builtin named types are
 * judged by their readonly form, own types are left to member search.
 */
const declaredOutside = (project: Project, type: Type): Option.Option<Found> =>
  pipe(
    Option.fromNullishOr(type.getSymbol()),
    Option.flatMap((symbol): Option.Option<Found> => {
      const origin = originOf(project)(symbol);
      if (origin === "package") {
        return Option.some(Option.none());
      }
      if (origin === "own" || !isNamed(type)) {
        return Option.none();
      }
      return Option.some(formOf(project)(symbol.name));
    }),
  );

/** Tells whether an object type is declared in a package or hidden behind an opaque alias. */
const isOutside = (project: Project, type: Type): boolean =>
  isOpaqueAlias(project, type) ||
  (type.isObjectType() && Option.exists(declaredOutside(project, type), Option.isNone));

/**
 * Finds the object type a mapped type takes its properties from, when its template indexes into
 * one.
 */
const sourceOf = (type: Type): Option.Option<Type> => {
  if (!type.isMappedType()) {
    return Option.none();
  }
  const template = type.getTemplateType();
  if (!template.isIndexedAccessType()) {
    return Option.none();
  }
  return Option.some(template.getObjectType());
};

/**
 * Lists property names a mapped type copies from outside types, so they are not blamed on the
 * project.
 */
const takenFromOutside =
  (project: Project) =>
  (type: Type): readonly string[] => {
    if (isOutside(project, type)) {
      return pipe(
        type.getProperties(),
        Arr.map((property) => property.name),
      );
    }
    if (type.isUnionType() || type.isIntersectionType()) {
      return pipe(type.getTypes(), Arr.flatMap(takenFromOutside(project)));
    }
    return pipe(
      sourceOf(type),
      Option.map(takenFromOutside(project)),
      Option.getOrElse((): readonly string[] => []),
    );
  };

/**
 * Searches the type arguments of an array or tuple reference and puts the element segment in front
 * of what it finds.
 */
const elementsPart = (search: Search, type: Type): Found => {
  if (!type.isTypeReference()) {
    return Option.none();
  }
  return pipe(
    firstPart(search, search.project.checker.getTypeArguments(type)),
    Option.map(under(ELEMENT)),
  );
};

/** Reports a mutable array, or otherwise searches the elements of a readonly one. */
const arrayPart = (search: Search, type: Type): Found => {
  const mutable = pipe(
    Option.fromNullishOr(type.getSymbol()),
    Option.exists((symbol) => symbol.name === MUTABLE_ARRAY),
  );
  if (mutable) {
    return here({ kind: "array" });
  }
  return elementsPart(search, type);
};

/** Reports a tuple that is not readonly, or otherwise searches its elements. */
const tuplePart = (search: Search, type: Type): Found => {
  if (type.isTupleType() && !type.getTarget().readonly) {
    return here({ kind: "tuple" });
  }
  return elementsPart(search, type);
};

/** Tells whether a property's escaped name starts with a prefix. */
const named =
  (prefix: string) =>
  (property: TypeSymbol): boolean =>
    pipe(String(property.escapedName), Str.startsWith(prefix));

/** Tells whether a property can be assigned, leaving out readonly ones and private class fields. */
const isWritable =
  (checker: Checker) =>
  (property: TypeSymbol): boolean =>
    !checker.isReadonlySymbol(property) && !named(PRIVATE_NAME)(property);

/** Keeps properties that can appear in a path, leaving out private fields and symbol keys. */
const isStringNamed = (property: TypeSymbol): boolean =>
  !named(PRIVATE_NAME)(property) && !named(SYMBOL_NAME)(property);

/** Tells whether a property is declared in the project, a package or the builtin library. */
const declaredIn =
  (project: Project, origin: Origin) =>
  (property: TypeSymbol): boolean =>
    originOf(project)(property) === origin;

/** Reports a property inherited from a builtin owner that has a readonly counterpart. */
const inheritedForm =
  (project: Project) =>
  (property: TypeSymbol): Found =>
    pipe(
      Option.fromNullishOr(property.getParent()),
      Option.flatMap((owner) => formOf(project)(owner.name)),
    );

/** Searches the types of the project's own properties and records the property name in the path. */
const propertyTypesPart = (search: Search, properties: readonly TypeSymbol[]): Found => {
  const judged = pipe(properties, Arr.filter(isStringNamed));
  return pipe(
    Arr.zip(judged, search.project.checker.getTypeOfSymbol(judged)),
    Arr.findFirst(([property, type]) =>
      pipe(search.partOf(type), Option.map(under(property.name))),
    ),
  );
};

/** Reports an index signature that is not readonly, or searches the values of a readonly one. */
const indexPart = (search: Search, type: Type): Found =>
  pipe(
    type.getIndexInfos(),
    Arr.findFirst((info) => {
      if (!info.isReadonly) {
        return here({ kind: "index" });
      }
      return pipe(search.partOf(info.valueType), Option.map(under(ELEMENT)));
    }),
  );

/**
 * Searches an object's members: own writable properties first, then builtin inherited forms, then
 * nested property types, then index signatures.
 */
const membersPart = (search: Search, type: Type): Found => {
  const { project } = search;
  const properties = type.getProperties();
  const taken = pipe(
    sourceOf(type),
    Option.map(takenFromOutside(project)),
    Option.getOrElse((): readonly string[] => []),
  );
  const own = pipe(
    properties,
    Arr.filter(
      (property) => declaredIn(project, "own")(property) && !Arr.contains(taken, property.name),
    ),
  );
  return pipe(
    own,
    Arr.findFirst(isWritable(project.checker)),
    Option.map((property): WritablePart => ({
      path: [property.name],
      mutability: { kind: "property" },
    })),
    Option.orElse(() =>
      pipe(
        properties,
        Arr.filter(declaredIn(project, "builtin")),
        Arr.findFirst(inheritedForm(project)),
      ),
    ),
    Option.orElse(() => propertyTypesPart(search, own)),
    Option.orElse(() => indexPart(search, type)),
  );
};

/** Tells whether a type is a plain function with call signatures and no properties. */
const isFunction = (type: Type): boolean =>
  Arr.isReadonlyArrayNonEmpty(type.getCallSignatures()) &&
  Arr.isReadonlyArrayEmpty(type.getProperties());

/** Dispatches an object type to the array, tuple, outside-declaration or member search. */
const objectPart = (search: Search, type: Type): Found => {
  if (isFunction(type)) {
    return Option.none();
  }
  if (search.project.checker.isArrayType(type)) {
    return arrayPart(search, type);
  }
  if (type.isTupleType()) {
    return tuplePart(search, type);
  }
  return pipe(
    declaredOutside(search.project, type),
    Option.getOrElse(() => membersPart(search, type)),
  );
};

/**
 * Searches one type, going through unions, intersections and both branches of conditional types and
 * skipping opaque aliases.
 */
const typePart = (search: Search, type: Type): Found => {
  if (isOpaqueAlias(search.project, type)) {
    return Option.none();
  }
  if (type.isUnionType() || type.isIntersectionType()) {
    return firstPart(search, type.getTypes());
  }
  if (type.isConditionalType()) {
    return firstPart(search, [type.getTrueType(), type.getFalseType()]);
  }
  if (!type.isObjectType()) {
    return Option.none();
  }
  return objectPart(search, type);
};

/**
 * Finds the first spot inside a type that can be mutated, guarding against recursive types, so a
 * lint rule can demand readonly types.
 */
export const writablePartOf =
  (project: Project) =>
  (type: Type): Option.Option<WritablePart> => {
    const seen = new Set<Type>();
    const partOf = (inner: Type): Found => {
      if (seen.has(inner)) {
        return Option.none();
      }
      seen.add(inner);
      return typePart({ project, partOf }, inner);
    };
    return partOf(type);
  };
