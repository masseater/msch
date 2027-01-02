import { createRequire } from "node:module";

import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { startsWithAny } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Schema, String as Str, pipe } from "effect";
import type { Node } from "tsrs/ast";
import { isIdentifier, isInterfaceDeclaration, isVariableDeclaration } from "tsrs/ast/is";
import type { NodeHandle, Project, Symbol as TypeSymbol, Type } from "tsrs/sync";

import { originOf } from "#/define-lint-rules/read-types/declared-outside.ts";
import { membersOf } from "#/define-lint-rules/read-types/effect-types.ts";

import { isNullish } from "./empty-type.ts";

/** @hime5 msch.drawing-types.packages */
const PACKAGES: readonly string[] = [
  "@r_masseater/effect-three",
  "@types/three",
  "@webgpu/types",
  "three",
];

/** @hime5 msch.drawing-types.package-prefix */
const PACKAGE_PREFIX = "@effect-three/";

/** @hime5 msch.drawing-types.dom-names */
const DOM_NAMES: readonly string[] = [
  "HTMLCanvasElement",
  "ImageBitmapRenderingContext",
  "ImageData",
  "Path2D",
];

/** @hime5 msch.drawing-types.dom-prefixes */
const DOM_PREFIXES = [
  "ANGLE_",
  "Canvas",
  "EXT_",
  "GPU",
  "KHR_",
  "OES_",
  "OVR_",
  "OffscreenCanvas",
  "WEBGL_",
  "WebGL",
] as const;

/** @hime5 msch.drawing-types.reach-depth */
const REACH_DEPTH = 3;

/** @hime5 msch.drawing-types.no-depth */
const NO_DEPTH = 0;

/** @hime5 msch.drawing-types.one-level */
const ONE_LEVEL = 1;

/** @hime5 msch.drawing-types.manifest */
const Manifest = Schema.Struct({ name: Schema.String });

const decodeManifest = Schema.decodeUnknownOption(Manifest);

/** @hime5 msch.drawing-types.drawing-directories-cache */
const directories = new WeakMap<Project, Map<string, boolean>>();

/** @hime5 msch.drawing-types.drawing-symbols-cache */
const symbols = new WeakMap<TypeSymbol, boolean>();

/** @hime5 msch.drawing-types.parts-cache */
const parts = new WeakMap<Type, readonly Type[]>();

/** @hime5 msch.drawing-types.reaching-cache */
const reaching = new WeakMap<Type, boolean>();

const packageNameIn = (directory: string): Option.Option<string> =>
  pipe(
    `./${PACKAGE_JSON_FILE}`,
    Option.liftThrowable((file: string): unknown => createRequire(`${directory}/`)(file)),
    Option.flatMap(decodeManifest),
    Option.map(({ name }) => name),
  );

const isDrawingPackage = (name: string): boolean =>
  Arr.contains(PACKAGES, name) || Str.startsWith(PACKAGE_PREFIX)(name);

const isDrawingGlobal = (name: string): boolean =>
  Arr.contains(DOM_NAMES, name) || startsWithAny(DOM_PREFIXES)(name);

const globalAround = (node: Node): Option.Option<string> => {
  if (isInterfaceDeclaration(node) || isVariableDeclaration(node)) {
    return pipe(
      Option.liftPredicate(node.name, isIdentifier),
      Option.map(({ text }) => text),
    );
  }
  return pipe(Option.fromNullishOr(node.parent), Option.flatMap(globalAround));
};

const isDrawingDeclaration =
  (project: Project) =>
  (handle: NodeHandle): boolean => {
    const metadata = Option.fromNullishOr(project.program.getSourceFileMetadataByPath(handle.path));
    if (Option.exists(metadata, ({ isDefaultLibrary }) => isDefaultLibrary)) {
      return pipe(
        Option.fromNullishOr(handle.resolve(project)),
        Option.flatMap(globalAround),
        Option.exists(isDrawingGlobal),
      );
    }
    return pipe(
      metadata,
      Option.exists(({ packageJsonDirectory }) =>
        directories
          .getOrInsertComputed(project, () => new Map<string, boolean>())
          .getOrInsertComputed(packageJsonDirectory, () =>
            Option.exists(packageNameIn(packageJsonDirectory), isDrawingPackage),
          ),
      ),
    );
  };

export const isDrawingSymbol =
  (project: Project) =>
  (symbol: TypeSymbol): boolean =>
    symbols.getOrInsertComputed(
      symbol,
      () =>
        Arr.isReadonlyArrayNonEmpty(symbol.declarations) &&
        pipe(symbol.declarations, Arr.every(isDrawingDeclaration(project))),
    );

const isDrawing =
  (project: Project) =>
  (type: Type): boolean =>
    pipe(Option.fromNullishOr(type.getSymbol()), Option.exists(isDrawingSymbol(project)));

const presentIn = (type: Type): readonly Type[] =>
  pipe(
    membersOf(type),
    Arr.filter((member) => !isNullish(member)),
  );

export const isDrawn =
  (project: Project) =>
  (type: Type): boolean => {
    const members = presentIn(type);
    return Arr.isReadonlyArrayNonEmpty(members) && pipe(members, Arr.every(isDrawing(project)));
  };

const partsOf =
  (project: Project) =>
  (type: Type): readonly Type[] =>
    parts.getOrInsertComputed(type, () => {
      const { checker } = project;
      const held = pipe(
        Option.liftPredicate(type, (given) => given.isTypeReference()),
        Option.map((given) => checker.getTypeArguments(given)),
        Option.getOrElse((): readonly Type[] => []),
      );
      const isOutside = pipe(
        Option.fromNullishOr(type.getSymbol()),
        Option.exists((symbol) => originOf(project)(symbol) !== "own"),
      );
      if (isOutside || !type.isObjectType()) {
        return pipe(held, Arr.flatMap(presentIn));
      }
      return pipe(
        type.getProperties(),
        Arr.map((property) => checker.getTypeOfSymbol(property)),
        Arr.appendAll(held),
        Arr.flatMap(presentIn),
      );
    });

const reachesDrawing = (project: Project, types: ReadonlySet<Type>, depth: number): boolean => {
  const found = [...types];
  if (pipe(found, Arr.some(isDrawing(project)))) {
    return true;
  }
  if (depth === NO_DEPTH) {
    return false;
  }
  const inner = pipe(found, Arr.flatMap(partsOf(project)));
  return reachesDrawing(project, new Set(inner), depth - ONE_LEVEL);
};

export const holdsDrawing =
  (project: Project) =>
  (type: Type): boolean =>
    reaching.getOrInsertComputed(type, () =>
      reachesDrawing(project, new Set(presentIn(type)), REACH_DEPTH),
    );
