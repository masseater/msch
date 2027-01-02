import { importedName } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import { nodeOf } from "#/define-lint-rules/autofix.ts";
import type { RepairOf } from "#/define-lint-rules/autofix.ts";

/** @hime5 msch.import-repair.repair */
export type ImportRepair = RepairOf<ESTree.ImportDeclaration>;

const namedSpecifiers = (
  node: ESTree.ImportDeclaration,
): Option.Option<readonly ESTree.ImportSpecifier[]> =>
  pipe(
    node.specifiers,
    Arr.map(nodeOf("ImportSpecifier")),
    Option.all,
    Option.filter((specifiers) => Arr.isReadonlyArrayNonEmpty(specifiers)),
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
