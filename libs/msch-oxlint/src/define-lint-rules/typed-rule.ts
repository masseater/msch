import { withTypeInformation } from "@r_masseater/oxlint-typed-rules";
import type { Rule, RuleMeta, Visitor } from "vite-plus/lint/plugins";

export type TypedContext = Parameters<Parameters<typeof withTypeInformation>[0]["create"]>[0];

export type ParserServices = TypedContext["sourceCode"]["parserServices"];

/** @hime5 msch.typed-rule.typed-rule-parts */
export interface TypedRuleParts {
  readonly meta: RuleMeta;
  readonly visitorOf: (context: TypedContext, services: ParserServices) => Visitor;
}

export const typedRuleOf = ({ meta, visitorOf }: TypedRuleParts): Rule =>
  withTypeInformation({
    meta,
    create: (context) => visitorOf(context, context.sourceCode.parserServices),
  });
