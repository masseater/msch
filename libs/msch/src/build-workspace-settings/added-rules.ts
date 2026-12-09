import { Schema } from "effect";

/** @hime5 msch.added-rules.enabled */
const Enabled = Schema.Literals(["error", "deny"]);

/** @hime5 msch.added-rules.enabled-with-options */
const EnabledWithOptions = Schema.mutable(
  Schema.TupleWithRest(Schema.Tuple([Enabled]), [Schema.Unknown]),
);

/** @hime5 msch.added-rules.added-rule */
const AddedRule = Schema.Union([Enabled, EnabledWithOptions]);

/** @hime5 msch.added-rules.added-rules */
export const AddedRules = Schema.Record(Schema.String, AddedRule);

export type AddedRulesValue = typeof AddedRules.Type;
