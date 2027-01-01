import { memberSegmentOf } from "@r_masseater/msch-workspace/read-estree";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { ESTree } from "vite-plus/lint/plugins";

/** @hime5 msch.recovery-call.effect-namespace */
const EFFECT = "Effect";

/** @hime5 msch.recovery-call.discarding-recoveries */
const DISCARDING = ["ignore", "ignoreCause", "option", "orElseSucceed"] as const;

/** @hime5 msch.recovery-call.handling-recoveries */
const HANDLING = ["catch", "catchCause", "catchTag"] as const;

/** @hime5 msch.recovery-call.recording-taps */
const RECORDING = ["tapCause", "tapCauseIf", "tapError", "tapErrorTag"] as const;

/** @hime5 msch.recovery-call.recovery */
export interface Recovery {
  readonly name: string;
  readonly applied: ESTree.CallExpression | ESTree.MemberExpression;
  readonly given: readonly ESTree.Argument[];
}

export const memberOf =
  (namespaces: readonly string[]) =>
  (node: ESTree.Node): Option.Option<string> => {
    if (
      node.type !== "MemberExpression" ||
      node.object.type !== "Identifier" ||
      !Arr.contains(namespaces, node.object.name)
    ) {
      return Option.none();
    }
    return memberSegmentOf(node);
  };

export const recoveryOf = (node: ESTree.MemberExpression): Option.Option<Recovery> =>
  pipe(
    memberOf([EFFECT])(node),
    Option.filter((name) => Arr.contains([...DISCARDING, ...HANDLING], name)),
    Option.map((name): Recovery => {
      const { parent } = node;
      if (parent.type === "CallExpression" && parent.callee === node) {
        return { name, applied: parent, given: parent.arguments };
      }
      return { name, applied: node, given: [] };
    }),
  );

export const argumentIndex = (
  call: ESTree.CallExpression,
  node: ESTree.Node,
): Option.Option<number> =>
  pipe(
    call.arguments,
    Arr.findFirstIndex((argument) => argument === node),
  );

const isRecordingTap = (node: ESTree.Node): boolean =>
  node.type === "CallExpression" &&
  pipe(
    memberOf([EFFECT])(node.callee),
    Option.exists((name) => Arr.contains(RECORDING, name)),
  );

const isRecordedBefore = ({ applied }: Recovery): boolean => {
  const { parent } = applied;
  return (
    parent.type === "CallExpression" &&
    pipe(
      argumentIndex(parent, applied),
      Option.exists((index) => pipe(parent.arguments, Arr.take(index), Arr.some(isRecordingTap))),
    )
  );
};

const turnsLoggingOn = (node: ESTree.ObjectPropertyKind): boolean =>
  node.type === "Property" &&
  node.key.type === "Identifier" &&
  node.key.name === "log" &&
  !(node.value.type === "Literal" && node.value.value === false);

const isLogged = ({ given }: Recovery): boolean =>
  pipe(
    given,
    Arr.some(
      (argument) =>
        argument.type === "ObjectExpression" && pipe(argument.properties, Arr.some(turnsLoggingOn)),
    ),
  );

export const isRecorded = (recovery: Recovery): boolean =>
  isRecordedBefore(recovery) || isLogged(recovery);

export const handlerOf = ({ name, given }: Recovery): Option.Option<ESTree.Argument> =>
  pipe(
    Arr.last(given),
    Option.filter(() => Arr.contains(HANDLING, name)),
  );

const stringsOf = (node: ESTree.Node): readonly string[] => {
  if (node.type === "Literal" && Predicate.isString(node.value)) {
    return [node.value];
  }
  if (node.type !== "ArrayExpression") {
    return [];
  }
  const elements: readonly (ESTree.Node | null)[] = node.elements;
  return pipe(elements, Arr.filter(Predicate.isNotNull), Arr.flatMap(stringsOf));
};

export const recoveredTags = ({ name, given }: Recovery): readonly string[] =>
  pipe(
    given,
    Arr.filter(() => name === "catchTag"),
    Arr.flatMap(stringsOf),
  );

/** @hime5 msch.recovery-call.effect-runner */
const EFFECT_RUNNER = "run";

export const isEffectRun = (node: ESTree.Node): boolean =>
  pipe(memberOf(["Effect"])(node), Option.exists(Str.startsWith(EFFECT_RUNNER))) ||
  pipe(memberOf(["ManagedRuntime"])(node), Option.contains("make"));
