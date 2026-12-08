import { Array as Arr, Option, Schema, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

/**
 * Explains that min and max belong in separate queries because SQLite indexes only a lone aggregate
 * and D1 bills each row read.
 * @hime5 msch.separate-min-max.message
 */
const MESSAGE =
  "Select min and max in separate queries. SQLite uses an index for a lone min or max only, so one select with both reads every row in the range, and D1 bills each row read.";

/**
 * SQL aggregate functions that SQLite can answer from an index only when selected alone.
 * @hime5 msch.separate-min-max.aggregates
 */
const AGGREGATES = ["min", "max"] as const;

/** One of the extreme-value SQL aggregates the rule looks for. */
type Aggregate = (typeof AGGREGATES)[number];

/** Shape of a call to the min or max query builder function. */
const AggregateCallSchema = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: Schema.Struct({
    type: Schema.Literal("Identifier"),
    name: Schema.Literals(AGGREGATES),
  }),
});

/** Shape of one field in the object passed to select. */
const PropertySchema = Schema.Struct({
  type: Schema.Literal("Property"),
  value: Schema.Unknown,
});

/** Shape of a select method access on a query builder. */
const SelectMemberSchema = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  computed: Schema.Literal(false),
  property: Schema.Struct({
    type: Schema.Literal("Identifier"),
    name: Schema.Literal("select"),
  }),
});

/** Decodes a select call on a query builder with its arguments. */
const decodeSelect = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: SelectMemberSchema,
    arguments: Schema.Array(Schema.Unknown),
  }),
);

/** Decodes the object literal that names the selected fields. */
const decodeFields = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(Schema.Unknown),
  }),
);

/** Decodes one selected field. */
const decodeProperty = Schema.decodeUnknownOption(PropertySchema);

/** Decodes a min or max call used as a selected field. */
const decodeAggregate = Schema.decodeUnknownOption(AggregateCallSchema);

/** Reads which extreme-value aggregate a selected field computes, if any. */
const aggregateNameOf = (field: unknown): Option.Option<Aggregate> =>
  pipe(
    decodeProperty(field),
    Option.flatMap((property) => decodeAggregate(property.value)),
    Option.map((call) => call.callee.name),
  );

/** Collects the extreme-value aggregates among the selected fields. */
const aggregatesOf = (fields: readonly unknown[]): readonly Aggregate[] =>
  pipe(fields, Arr.map(aggregateNameOf), Arr.getSomes);

/** Recognizes a select that computes both min and max in one query. */
const selectsBoth = (node: unknown): boolean =>
  pipe(
    decodeSelect(node),
    Option.flatMap((call) => Arr.head(call.arguments)),
    Option.flatMap(decodeFields),
    Option.map((fields) => aggregatesOf(fields.properties)),
    Option.exists((found) => Arr.contains(found, "min") && Arr.contains(found, "max")),
  );

/**
 * Lint rule that reports one query selecting both min and max, which makes SQLite and D1 scan the
 * whole range.
 * @hime5 msch.separate-min-max.rule
 */
export const separateMinMax: Rule = {
  meta: { type: "problem" },
  create: (context) => ({
    CallExpression: (node): void => {
      if (selectsBoth(node)) {
        context.report({ node, message: MESSAGE });
      }
    },
  }),
};
