import { unwrapExpression } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

import type { FunctionNode } from "#/define-lint-rules/body-nodes.ts";
import { isOfFunction } from "#/define-lint-rules/read-types/variable-references.ts";
import type { References, Variable } from "#/define-lint-rules/read-types/variable-references.ts";
import type { ParserServices } from "#/define-lint-rules/typed-rule.ts";

import {
  functionEffect,
  functionIn,
  handedOn,
  isDiscarded,
  methodEffect,
  returnsNothing,
} from "./drawing-calls.ts";
import type { Call } from "./drawing-calls.ts";
import { changedOwner, isDrawingAt, isOwnAt } from "./drawing-owner.ts";
import type { Owner } from "./drawing-owner.ts";
import { bodyNodes } from "./function-body.ts";
import { writtenBy } from "./state-writes.ts";

/** @hime5 msch.drawing-effects.judged-cache */
const judged = new WeakMap<FunctionNode, Option.Option<Owner>>();

/** @hime5 msch.drawing-effects.named-call */
interface NamedCall {
  readonly call: Call;
  readonly callee: ESTree.Node;
  readonly variable: Variable;
}

/** @hime5 msch.drawing-effects.effects-of */
type EffectsOf = (nodes: readonly ESTree.Node[]) => readonly Owner[];

/** @hime5 msch.drawing-effects.drawing-only */
type DrawingOnly = (nodes: readonly ESTree.Node[]) => boolean;

/** @hime5 msch.drawing-effects.inspection */
interface Inspection {
  readonly services: ParserServices;
  readonly references: References;
  readonly written: ReturnType<typeof writtenBy>;
}

const isRebinding = (references: References, target: ESTree.Node): boolean =>
  target.type === "VariableDeclaration" ||
  (target.type === "Identifier" && Option.exists(references.variableOf(target), isOfFunction));

const summed = (effects: readonly Owner[]): Option.Option<Owner> =>
  pipe(
    ["hidden", "drawing"] as const,
    Arr.findFirst((effect) => Arr.contains(effects, effect)),
  );

const effectIn = (
  { services }: Inspection,
  node: FunctionNode,
  effectsOf: EffectsOf,
): Option.Option<Owner> =>
  pipe(
    Option.fromNullishOr(judged.get(node)),
    Option.getOrElse(() => {
      judged.set(node, Option.none());
      const effect = summed(effectsOf(bodyNodes(services, node)));
      judged.set(node, effect);
      return effect;
    }),
  );

const moduleEffect = (
  inspection: Inspection,
  { call, callee, variable }: NamedCall,
  effectsOf: EffectsOf,
): Owner => {
  const { services } = inspection;
  if (isDrawingAt(services, callee)) {
    return "drawing";
  }
  if (!isOwnAt(services, callee) || !returnsNothing(services, call)) {
    return "hidden";
  }
  return pipe(
    functionIn(variable),
    Option.flatMap((node) => effectIn(inspection, node, effectsOf)),
    Option.getOrElse(() => handedOn(services, call)),
  );
};

const callEffect = (inspection: Inspection, call: Call, effectsOf: EffectsOf): Owner => {
  const { services, references } = inspection;
  const callee = unwrapExpression(call.callee);
  if (callee.type === "MemberExpression") {
    return methodEffect(services, callee);
  }
  return pipe(
    references.variableOf(callee),
    Option.map((variable) => {
      if (isOfFunction(variable)) {
        return functionEffect(variable);
      }
      return moduleEffect(inspection, { call, callee, variable }, effectsOf);
    }),
    Option.getOrElse((): Owner => "hidden"),
  );
};

const effectsAt = (
  inspection: Inspection,
  node: ESTree.Node,
  effectsOf: EffectsOf,
): readonly Owner[] => {
  const { services, references, written } = inspection;
  const targets = written(node);
  if (Arr.isReadonlyArrayNonEmpty(targets)) {
    return pipe(
      targets,
      Arr.filter((target) => node.type === "CallExpression" || !isRebinding(references, target)),
      Arr.map((target) => changedOwner(services, references, target)),
    );
  }
  if (
    (node.type === "CallExpression" || node.type === "NewExpression") &&
    (isDiscarded(node) || returnsNothing(services, node))
  ) {
    return [callEffect(inspection, node, effectsOf)];
  }
  return [];
};

const bodyEffects =
  (inspection: Inspection): EffectsOf =>
  (nodes) =>
    pipe(
      nodes,
      Arr.flatMap((node) => effectsAt(inspection, node, bodyEffects(inspection))),
    );

export const drawingOnly = (services: ParserServices, references: References): DrawingOnly => {
  const effectsOf = bodyEffects({
    services,
    references,
    written: writtenBy(services),
  });
  return (nodes) => {
    const effects = effectsOf(nodes);
    return (
      Arr.contains(effects, "drawing") &&
      !Arr.contains(effects, "given") &&
      !Arr.contains(effects, "hidden")
    );
  };
};
