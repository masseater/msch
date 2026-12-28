import { childNodesOf } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { patternBindingNames } from "./ast-walk.ts";
import type { IdentifierNode } from "./ast-walk.ts";
import { unwrapExpression } from "./static-values.ts";

/** @hime5 msch.oracle-rules.file-graph.declarations */
export type FileDeclarations = ReadonlyMap<string, readonly ESTree.Node[]>;

/** @hime5 msch.oracle-rules.file-graph.declaration-entry */
type DeclarationEntry = readonly [string, ESTree.Node];

/** @hime5 msch.oracle-rules.file-graph.dfs-frame */
interface DfsFrame {
  readonly node: ESTree.Node;
  readonly shadowed: ReadonlySet<string>;
}

/** @hime5 msch.oracle-rules.file-graph.zero */
const ZERO = 0;

const variableEntriesOf = (decl: ESTree.VariableDeclaration): readonly DeclarationEntry[] =>
  pipe(
    decl.declarations,
    Arr.flatMap((declarator): readonly DeclarationEntry[] => {
      const { init } = declarator;
      if (Predicate.isNull(init)) {
        return [];
      }
      return pipe(
        patternBindingNames(declarator.id),
        Arr.map((name): DeclarationEntry => [name, init]),
      );
    }),
  );

const statementEntriesOf = (statement: ESTree.Statement): readonly DeclarationEntry[] => {
  if (statement.type === "FunctionDeclaration" && Predicate.isNotNull(statement.id)) {
    return [[statement.id.name, statement]];
  }
  if (statement.type === "ClassDeclaration" && Predicate.isNotNull(statement.id)) {
    return [[statement.id.name, statement]];
  }
  if (statement.type === "VariableDeclaration") {
    return variableEntriesOf(statement);
  }
  return [];
};

const isTsOnlyExport = (
  declaration: NonNullable<ESTree.ExportNamedDeclaration["declaration"]>,
): boolean =>
  declaration.type === "TSTypeAliasDeclaration" ||
  declaration.type === "TSInterfaceDeclaration" ||
  declaration.type === "TSEnumDeclaration" ||
  declaration.type === "TSModuleDeclaration" ||
  declaration.type === "TSDeclareFunction";

const exportDeclarationEntriesOf = (
  declaration: ESTree.ExportNamedDeclaration["declaration"],
): readonly DeclarationEntry[] => {
  if (Predicate.isNull(declaration) || isTsOnlyExport(declaration)) {
    return [];
  }
  return statementEntriesOf(declaration);
};

const moduleItemEntriesOf = (item: ESTree.Program["body"][number]): readonly DeclarationEntry[] => {
  if (item.type === "ExportNamedDeclaration") {
    return exportDeclarationEntriesOf(item.declaration);
  }
  if (
    item.type === "ImportDeclaration" ||
    item.type === "ExportDefaultDeclaration" ||
    item.type === "ExportAllDeclaration"
  ) {
    return [];
  }
  return statementEntriesOf(item);
};

export const collectFileDeclarations = (program: ESTree.Program): FileDeclarations => {
  const declarations = new Map<string, readonly ESTree.Node[]>();
  for (const [name, node] of pipe(program.body, Arr.flatMap(moduleItemEntriesOf))) {
    const existing = Option.getOrElse(
      Option.fromNullishOr(declarations.get(name)),
      (): readonly ESTree.Node[] => [],
    );
    declarations.set(name, [...existing, node]);
  }
  return declarations;
};

const firstDeclarationOf = (
  declarations: FileDeclarations,
  name: string,
): Option.Option<ESTree.Node> =>
  pipe(Option.fromNullishOr(declarations.get(name)), Option.flatMap(Arr.head));

export const resolveLocalNode = (
  declarations: FileDeclarations,
  node: ESTree.Node,
): ESTree.Node => {
  const visited = new Set<string>();
  let current = unwrapExpression(node);
  while (current.type === "Identifier" && !visited.has(current.name)) {
    visited.add(current.name);
    const next = firstDeclarationOf(declarations, current.name);
    if (Option.isNone(next)) {
      return current;
    }
    current = unwrapExpression(next.value);
  }
  return current;
};

const isDeclarationIdOf = (parent: ESTree.Node, node: IdentifierNode): boolean => {
  if (
    (parent.type === "FunctionDeclaration" ||
      parent.type === "FunctionExpression" ||
      parent.type === "ClassDeclaration" ||
      parent.type === "ClassExpression") &&
    parent.id === node
  ) {
    return true;
  }
  return parent.type === "VariableDeclarator" && parent.id === node;
};

/** @hime5 msch.oracle-rules.file-graph.non-reference-parent-types */
const NON_REFERENCE_PARENT_TYPES: ReadonlySet<string> = new Set([
  "ImportSpecifier",
  "ImportDefaultSpecifier",
  "ImportNamespaceSpecifier",
  "LabeledStatement",
  "BreakStatement",
  "ContinueStatement",
]);

const isPropertyKeyOrMember = (parent: ESTree.Node, node: IdentifierNode): boolean => {
  if (parent.type === "MemberExpression") {
    return !parent.computed && parent.property === node;
  }
  if (parent.type === "Property") {
    return !parent.computed && !parent.shorthand && parent.key === node;
  }
  return false;
};

const isNonReferenceParent = (parent: ESTree.Node, node: IdentifierNode): boolean =>
  isPropertyKeyOrMember(parent, node) || NON_REFERENCE_PARENT_TYPES.has(parent.type);

export const isReferenceIdentifier = (node: IdentifierNode): boolean => {
  const { parent } = node;
  if (Predicate.isNullish(parent)) {
    return true;
  }
  return !isDeclarationIdOf(parent, node) && !isNonReferenceParent(parent, node);
};

const isTypeOnlyNode = (node: ESTree.Node): boolean =>
  node.type === "TSTypeAnnotation" ||
  node.type === "TSTypeParameterDeclaration" ||
  node.type === "TSTypeParameterInstantiation" ||
  node.type === "TSTypeAliasDeclaration" ||
  node.type === "TSInterfaceDeclaration" ||
  node.type === "TSTypeReference" ||
  node.type === "TSTypeQuery";

const blockBindingNames = (block: ESTree.BlockStatement): readonly string[] =>
  pipe(
    block.body,
    Arr.flatMap((statement): readonly string[] => {
      if (statement.type === "VariableDeclaration") {
        return pipe(
          statement.declarations,
          Arr.flatMap((decl) => patternBindingNames(decl.id)),
        );
      }
      if (statement.type === "FunctionDeclaration" && Predicate.isNotNull(statement.id)) {
        return [statement.id.name];
      }
      return [];
    }),
  );

const newBindingsInScope = (node: ESTree.Node): readonly string[] => {
  if (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  ) {
    return pipe(node.params, Arr.flatMap(patternBindingNames));
  }
  if (node.type === "BlockStatement") {
    return blockBindingNames(node);
  }
  if (node.type === "CatchClause" && Predicate.isNotNull(node.param)) {
    return patternBindingNames(node.param);
  }
  return [];
};

const extendedShadowed = (
  node: ESTree.Node,
  shadowed: ReadonlySet<string>,
): ReadonlySet<string> => {
  const added = newBindingsInScope(node);
  if (added.length === ZERO) {
    return shadowed;
  }
  return new Set([...shadowed, ...added]);
};

const targetFramesForIdentifier = (
  frame: DfsFrame,
  declarations: FileDeclarations,
  visitedDecls: ReadonlySet<string>,
): Option.Option<readonly [string, readonly DfsFrame[]]> => {
  const { node, shadowed } = frame;
  if (
    node.type !== "Identifier" ||
    !isReferenceIdentifier(node) ||
    shadowed.has(node.name) ||
    visitedDecls.has(node.name)
  ) {
    return Option.none();
  }
  return pipe(
    Option.fromNullishOr(declarations.get(node.name)),
    Option.map((targets) => {
      const frames = pipe(
        targets,
        Arr.map((target): DfsFrame => ({ node: target, shadowed: new Set<string>() })),
      );
      return [node.name, frames] as const;
    }),
  );
};

const childFramesOf = (frame: DfsFrame): readonly DfsFrame[] => {
  const nextShadowed = extendedShadowed(frame.node, frame.shadowed);
  return pipe(
    childNodesOf(frame.node),
    Arr.reverse,
    Arr.map((child): DfsFrame => ({ node: child, shadowed: nextShadowed })),
  );
};

/** @hime5 msch.oracle-rules.file-graph.frame-expansion */
interface FrameExpansion {
  readonly visitedName: Option.Option<string>;
  readonly frames: readonly DfsFrame[];
}

const expandFrame = (
  frame: DfsFrame,
  declarations: FileDeclarations,
  visitedDecls: ReadonlySet<string>,
): FrameExpansion => {
  const extra = targetFramesForIdentifier(frame, declarations, visitedDecls);
  const children = childFramesOf(frame);
  if (Option.isNone(extra)) {
    return { visitedName: Option.none(), frames: children };
  }
  const [name, frames] = extra.value;
  return { visitedName: Option.some(name), frames: [...frames, ...children] };
};

export const walkReachableFrom = (
  root: ESTree.Node,
  declarations: FileDeclarations,
  visit: (node: ESTree.Node, shadowed: ReadonlySet<string>) => boolean,
): void => {
  const visitedDecls = new Set<string>();
  const stack: DfsFrame[] = [{ node: root, shadowed: new Set<string>() }];
  while (stack.length > ZERO) {
    const frame = stack.pop();
    if (
      Predicate.isNotUndefined(frame) &&
      !isTypeOnlyNode(frame.node) &&
      visit(frame.node, frame.shadowed)
    ) {
      const step = expandFrame(frame, declarations, visitedDecls);
      pipe(
        step.visitedName,
        Option.map((name) => visitedDecls.add(name)),
      );
      stack.push(...step.frames);
    }
  }
};
