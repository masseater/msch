import { Schema } from "effect";

/** Severity that turns a lint rule on. */
const Enabled = Schema.Literals(["error", "deny"]);

/** A turned-on lint rule written with its options. */
const EnabledWithOptions = Schema.mutable(
  Schema.TupleWithRest(Schema.Tuple([Enabled]), [Schema.Unknown]),
);

/** A lint rule a repository turns on beyond the preset, with or without options. */
const AddedRule = Schema.Union([Enabled, EnabledWithOptions]);

/** Lint rules a repository turns on beyond the preset, by name. */
export const AddedRules = Schema.Record(Schema.String, AddedRule);

/** Lint rules a repository turns on beyond the preset. */
export type AddedRulesValue = typeof AddedRules.Type;
