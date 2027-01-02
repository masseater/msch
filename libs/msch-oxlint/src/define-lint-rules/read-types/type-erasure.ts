import { Array as Arr, Option, pipe } from "effect";
import type { Project, Type } from "tsrs/sync";

import { isDeclaredIn, originOf } from "./declared-outside.ts";
import { heldValue, isIntrinsicNamed, membersOf, propertyType } from "./effect-types.ts";

/** @hime5 msch.type-erasure.unchecked-types */
const UNCHECKED = ["any", "error"] as const;

/** @hime5 msch.type-erasure.widest-types */
const WIDEST = ["unknown"] as const;

/** @hime5 msch.type-erasure.bottom-type */
const BOTTOM = ["never"] as const;

/** @hime5 msch.type-erasure.nullish-types */
const NULLISH = ["null", "undefined"] as const;

/** @hime5 msch.type-erasure.non-primitive */
const NON_PRIMITIVE = ["object"] as const;

/** @hime5 msch.type-erasure.global-object */
const GLOBAL_OBJECT = "globalThis";

/** @hime5 msch.type-erasure.position-properties */
const POSITIONS = ["start", "range", "loc", "position"] as const;

/** @hime5 msch.type-erasure.erased-form */
export type ErasedForm = "dictionary" | "object" | "unknown";

const isOwnAlias = (project: Project, type: Type): boolean =>
  pipe(
    Option.fromNullishOr(type.getAliasSymbol()),
    Option.match({
      onNone: () => true,
      onSome: (alias) => originOf(project)(alias) !== "package",
    }),
  );

const isDictionary = (type: Type): boolean =>
  type.isObjectType() &&
  Arr.isReadonlyArrayNonEmpty(type.getIndexInfos()) &&
  Arr.isReadonlyArrayEmpty(type.getProperties());

const isOpenDictionary = (type: Type): boolean =>
  isDictionary(type) &&
  pipe(
    type.getIndexInfos(),
    Arr.every(({ valueType }) => isIntrinsicNamed([...WIDEST, ...NON_PRIMITIVE])(valueType)),
  );

const formOf = (project: Project, type: Type): Option.Option<ErasedForm> => {
  if (isIntrinsicNamed(WIDEST)(type)) {
    return Option.some("unknown");
  }
  if (isIntrinsicNamed(NON_PRIMITIVE)(type)) {
    return Option.some("object");
  }
  if (isOpenDictionary(type) && isOwnAlias(project, type)) {
    return Option.some("dictionary");
  }
  return Option.none();
};

/** @hime5 msch.type-erasure.forms-cache */
const forms = new WeakMap<Type, Option.Option<ErasedForm>>();

export const erasedForm =
  (project: Project) =>
  (type: Type): Option.Option<ErasedForm> =>
    forms.getOrInsertComputed(type, () => formOf(project, type));

const isSyntaxNode =
  (project: Project) =>
  (type: Type): boolean =>
    isDeclaredIn(project, "package")(type) &&
    pipe(
      POSITIONS,
      Arr.some((name) => Option.isSome(propertyType(project.checker, name)(type))),
    );

const hasKnownField =
  (project: Project) =>
  (type: Type): boolean =>
    pipe(
      project.checker.getTypeOfSymbol(type.getProperties()),
      Arr.some((field) => !isIntrinsicNamed([...UNCHECKED, ...WIDEST])(field)),
    );

const isCallable = (type: Type): boolean => Arr.isReadonlyArrayNonEmpty(type.getCallSignatures());

const isStructured =
  (project: Project) =>
  (type: Type): boolean =>
    type.isIntersectionType() ||
    (type.isObjectType() &&
      Arr.isReadonlyArrayEmpty(type.getIndexInfos()) &&
      hasKnownField(project)(type));

const isLostIn =
  (project: Project, form: ErasedForm) =>
  (type: Type): boolean => {
    if (form === "unknown") {
      return (
        isCallable(type) ||
        type.isLiteralType() ||
        type.isIntrinsicType() ||
        isStructured(project)(type)
      );
    }
    return isStructured(project)(type) && !isCallable(type);
  };

const isGlobalObject = (type: Type): boolean =>
  pipe(
    Option.fromNullishOr(type.getSymbol()),
    Option.exists(({ name }) => name === GLOBAL_OBJECT),
  );

const isOpen =
  (project: Project) =>
  (type: Type): boolean =>
    isIntrinsicNamed([...UNCHECKED, ...WIDEST, ...NON_PRIMITIVE])(type) ||
    type.isTypeParameter() ||
    isDictionary(type) ||
    isGlobalObject(type) ||
    isSyntaxNode(project)(type);

const valuesIn = (type: Type): readonly Type[] =>
  pipe(
    membersOf(type),
    Arr.filter((member) => !isIntrinsicNamed([...BOTTOM, ...NULLISH])(member)),
  );

export const losesType =
  (project: Project, form: ErasedForm) =>
  (types: readonly Type[]): boolean => {
    const values = pipe(types, Arr.flatMap(valuesIn));
    return (
      !pipe(values, Arr.some(isOpen(project))) && pipe(values, Arr.some(isLostIn(project, form)))
    );
  };

/** @hime5 msch.type-erasure.successes-cache */
const successes = new WeakMap<Type, Option.Option<Type>>();

export const successOf =
  (project: Project) =>
  (type: Type): Option.Option<Type> =>
    successes.getOrInsertComputed(type, () =>
      pipe(
        membersOf(type),
        Arr.map(heldValue(project.checker)),
        Option.all,
        Option.flatMap(Arr.head),
      ),
    );
