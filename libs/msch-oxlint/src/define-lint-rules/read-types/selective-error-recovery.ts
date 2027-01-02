import { Array as Arr, Option, pipe } from "effect";
import type { Type } from "tsrs/sync";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import {
  argumentIndex,
  handlerOf,
  isRecorded,
  recoveredTags,
  recoveryOf,
} from "#/define-lint-rules/recovery-call.ts";
import type { Recovery } from "#/define-lint-rules/recovery-call.ts";
import { typedRuleOf } from "#/define-lint-rules/typed-rule.ts";
import type { ParserServices, TypedContext } from "#/define-lint-rules/typed-rule.ts";

import { effectChannels, isIntrinsicNamed, returnedType } from "./effect-types.ts";
import { failureKinds, failuresIn, isTagged } from "./failure-kinds.ts";
import { isInFinalizer, signatureAt } from "./finalizer-position.ts";

/** @hime5 msch.selective-error-recovery.message */
const MESSAGE =
  'Effect.{{name}} drops every failure of {{failures}} alike, so a failure nobody expected passes for the one you meant. Recover from that one only, with Effect.catchTag or Effect.catchTags, or Effect.catchReason("PlatformError", "NotFound", ...) for a reason inside an error, and let the others fail, as they are or through Effect.mapError. Where the work must go on whatever fails, keep the failure: log it with Effect.ignore({ log: "Warn" }) or Effect.tapError, or read it in onFailure of Effect.match. FileSystem.exists already answers false for a missing path and needs no recovery for it.';

/** @hime5 msch.selective-error-recovery.message-id */
const MESSAGE_ID = "severalFailures";

/** @hime5 msch.selective-error-recovery.single-kind */
const SINGLE_KIND = 1;

/** @hime5 msch.selective-error-recovery.piped-value */
const PIPED_VALUE = 0;

const typeAt = (services: ParserServices, node: ESTree.Node): Type =>
  services.getTypeAtLocation(node).native;

const dataFirstFailure = (services: ParserServices, { given }: Recovery): Option.Option<Type> =>
  pipe(
    Arr.head(given),
    Option.flatMap((subject) =>
      effectChannels(services.program.native.checker)(typeAt(services, subject)),
    ),
    Option.map(({ failure }) => failure),
  );

const pipedFailure = (services: ParserServices, { applied }: Recovery): Option.Option<Type> => {
  const { checker } = services.program.native;
  const { parent } = applied;
  if (parent.type !== "CallExpression") {
    return Option.none();
  }
  return pipe(
    argumentIndex(parent, applied),
    Option.map((index) => checker.getParameterType(signatureAt(services, parent), index)),
    Option.flatMap((step) => Arr.head(step.getCallSignatures())),
    Option.filter((step) => Arr.isReadonlyArrayNonEmpty(step.parameters)),
    Option.flatMap((step) => effectChannels(checker)(checker.getParameterType(step, PIPED_VALUE))),
    Option.map(({ failure }) => failure),
  );
};

const droppedTogether = (
  services: ParserServices,
  recovery: Recovery,
): readonly (readonly Type[])[] => {
  const { checker } = services.program.native;
  const failures = pipe(
    dataFirstFailure(services, recovery),
    Option.orElse(() => pipedFailure(services, recovery)),
    Option.map(failuresIn(checker)),
    Option.getOrElse((): readonly Type[] => []),
  );
  return Arr.match(recoveredTags(recovery), {
    onEmpty: () => [failures],
    onNonEmpty: (tags) =>
      pipe(
        tags,
        Arr.map((tag) => pipe(failures, Arr.filter(isTagged(checker, tag)))),
      ),
  });
};

const readsFailure = (
  context: TypedContext,
  services: ParserServices,
  handler: ESTree.Node,
): boolean => {
  if (handler.type === "ArrowFunctionExpression" || handler.type === "FunctionExpression") {
    return pipe(
      context.sourceCode.getDeclaredVariables(handler),
      Arr.some(({ references }) => Arr.isReadonlyArrayNonEmpty(references)),
    );
  }
  return pipe(
    Arr.head(typeAt(services, handler).getCallSignatures()),
    Option.exists(({ parameters }) => Arr.isReadonlyArrayNonEmpty(parameters)),
  );
};

const failsAgain = (services: ParserServices, handler: ESTree.Node): boolean =>
  pipe(
    returnedType(typeAt(services, handler)),
    Option.flatMap(effectChannels(services.program.native.checker)),
    Option.exists(({ success }) => isIntrinsicNamed(["never"])(success)),
  );

const visitorOf = (context: TypedContext, services: ParserServices): Visitor => {
  const { checker } = services.program.native;
  const keepsFailure = (recovery: Recovery): boolean =>
    isRecorded(recovery) ||
    Option.exists(
      handlerOf(recovery),
      (handler) => readsFailure(context, services, handler) || failsAgain(services, handler),
    );
  return {
    MemberExpression: (node): void => {
      const recovery = pipe(
        recoveryOf(node),
        Option.filter((found) => !keepsFailure(found)),
      );
      if (Option.isNone(recovery)) {
        return;
      }
      const several = pipe(
        droppedTogether(services, recovery.value),
        Arr.findFirst((failures) => failureKinds(checker)(failures).length > SINGLE_KIND),
      );
      if (Option.isSome(several) && !isInFinalizer(services, recovery.value.applied)) {
        context.report({
          node,
          messageId: MESSAGE_ID,
          data: {
            name: recovery.value.name,
            failures: pipe(
              several.value,
              Arr.map((failure) => checker.typeToString(failure)),
              Arr.join(" | "),
            ),
          },
        });
      }
    },
  };
};

/** @hime5 msch.selective-error-recovery.rule */
export const selectiveErrorRecovery: Rule = typedRuleOf({
  meta: { type: "problem", messages: { [MESSAGE_ID]: MESSAGE } },
  visitorOf,
});
