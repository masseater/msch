import { Array as Arr, Option, pipe } from "effect";
import type { Project, Type } from "tsrs/sync";
import type { ESTree } from "vite-plus/lint/plugins";

import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import { isDeclaredIn } from "./declared-outside.ts";
import { readsByName } from "./parameter-reads.ts";
import { erasedForm } from "./type-erasure.ts";
import type { ErasedForm } from "./type-erasure.ts";
import { isWidened, typeAt } from "./widened-value.ts";

/** @hime5 msch.erased-argument.erased-argument */
export interface ErasedArgument {
  readonly argument: ESTree.Argument;
  readonly known: Type;
  readonly written: Type;
}

const isPassable = (form: Option.Option<ErasedForm>): boolean =>
  Option.exists(form, (found) => found !== "unknown");

export const erasedArguments = (
  services: ParserServices,
  node: ESTree.CallExpression,
): readonly ErasedArgument[] => {
  const project = services.program.native;
  const signature = project.checker.getResolvedSignature(services.esTreeNodeToTSNodeMap.get(node));
  const reads = readsByName(project, signature);
  return pipe(
    node.arguments,
    Arr.map((argument, index) => ({
      argument,
      index,
      known: typeAt(services, argument),
      written: project.checker.getParameterType(signature, index),
    })),
    Arr.filter(
      ({ argument, index, known, written }) =>
        argument.type !== "ObjectExpression" &&
        isPassable(erasedForm(project)(written)) &&
        isWidened(services, written, [known]) &&
        reads(index),
    ),
  );
};

export const takesErasedArgument = (project: Project, callee: Type): boolean =>
  isDeclaredIn(project, "own")(callee) &&
  pipe(
    callee.getCallSignatures(),
    Arr.some((signature) =>
      pipe(
        signature.parameters,
        Arr.some((_parameter, index) =>
          isPassable(erasedForm(project)(project.checker.getParameterType(signature, index))),
        ),
      ),
    ),
  );
