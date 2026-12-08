import { Schema } from "effect";

const Enabled = Schema.Literals(["error", "deny"]);

const EnabledWithOptions = Schema.mutable(
  Schema.TupleWithRest(Schema.Tuple([Enabled]), [Schema.Unknown]),
);

const AddedRule = Schema.Union([Enabled, EnabledWithOptions]);

export const AddedRules = Schema.Record(Schema.String, AddedRule);

export type AddedRulesValue = typeof AddedRules.Type;
