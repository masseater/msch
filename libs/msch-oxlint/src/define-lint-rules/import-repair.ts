import { importedName } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nodeOf } from "./autofix.ts";
import type { RepairOf } from "./autofix.ts";

/** @hime5 msch.import-repair.repair */
export type ImportRepair = RepairOf<ESTree.ImportDeclaration>;

const importOf = (specifiers: readonly string[], source: string): string =>
  `import { ${Arr.join(specifiers, ", ")} } from "${source}";`;

const namedSpecifiers = (
  node: ESTree.ImportDeclaration,
): Option.Option<readonly ESTree.ImportSpecifier[]> =>
  pipe(
    node.specifiers,
    Arr.map(nodeOf("ImportSpecifier")),
    Option.all,
    Option.filter((specifiers) => Arr.isReadonlyArrayNonEmpty(specifiers)),
  );

export const importingFrom =
  (name: string, target: string): ImportRepair =>
  (context, node) =>
    pipe(
      namedSpecifiers(node),
      Option.map((specifiers) => ({
        moved: pipe(
          specifiers,
          Arr.filter((specifier) => importedName(specifier) === name),
        ),
        kept: pipe(
          specifiers,
          Arr.filter((specifier) => importedName(specifier) !== name),
        ),
      })),
      Option.filter(({ moved }) => Arr.isReadonlyArrayNonEmpty(moved)),
      Option.map(({ kept, moved }) => {
        const textsOf = Arr.map((specifier: ESTree.ImportSpecifier) =>
          context.sourceCode.getText(specifier),
        );
        const imports = [importOf(textsOf(moved), target)];
        if (Arr.isReadonlyArrayNonEmpty(kept)) {
          imports.push(importOf(textsOf(kept), node.source.value));
        }
        return (fixer) => fixer.replaceText(node, Arr.join(imports, "\n"));
      }),
    );

export const importingByModule: ImportRepair = (_context, node) =>
  pipe(
    namedSpecifiers(node),
    Option.filter(Arr.every(({ importKind }) => importKind !== "type")),
    Option.map(
      Arr.map(
        (specifier) =>
          `import * as ${specifier.local.name} from "${node.source.value}/${importedName(specifier)}";`,
      ),
    ),
    Option.map((imports) => (fixer) => fixer.replaceText(node, Arr.join(imports, "\n"))),
  );
