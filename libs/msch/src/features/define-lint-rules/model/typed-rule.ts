import { withTypeInformation } from "@r_masseater/oxlint-typed-rules";
import type { ParserServices, TypedContext } from "@r_masseater/oxlint-typed-rules";
import { Option, pipe } from "effect";
import type { Rule, RuleMeta, Visitor } from "vite-plus/lint/plugins";

/**
 * What a lint rule needing type information supplies: its metadata and how to build a visitor from
 * the context and the parser services.
 */
export interface TypedRuleParts {
  readonly meta: RuleMeta;
  readonly visitorOf: (context: TypedContext, services: ParserServices) => Visitor;
}

/**
 * Builds a lint rule that runs with type information and visits nothing when the parser services
 * are missing.
 */
export const typedRuleOf = ({ meta, visitorOf }: TypedRuleParts): Rule =>
  withTypeInformation({
    meta,
    create: (context: TypedContext) =>
      pipe(
        Option.fromNullishOr(context.sourceCode.parserServices),
        Option.match({
          onNone: (): Visitor => ({}),
          onSome: (services) => visitorOf(context, services),
        }),
      ),
  });
