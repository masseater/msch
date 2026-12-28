import { Array as Arr, Option, Schema, pipe } from "effect";
import type { Rule } from "vite-plus/lint/plugins";

/** @hime5 msch.separate-min-max.message */
const MESSAGE =
  "Select min and max in separate queries. SQLite uses an index for a lone min or max only, so one select with both reads every row in the range, and D1 bills each row read.";

/** @hime5 msch.separate-min-max.aggregates */
const AGGREGATES = ["min", "max"] as const;

type Aggregate = (typeof AGGREGATES)[number];

/** @hime5 msch.separate-min-max.aggregate-call-schema */
const AggregateCallSchema = Schema.Struct({
  type: Schema.Literal("CallExpression"),
  callee: Schema.Struct({
    type: Schema.Literal("Identifier"),
    name: Schema.Literals(AGGREGATES),
  }),
});

/** @hime5 msch.separate-min-max.property-schema */
const PropertySchema = Schema.Struct({
  type: Schema.Literal("Property"),
  value: Schema.Unknown,
});

/** @hime5 msch.separate-min-max.select-member-schema */
const SelectMemberSchema = Schema.Struct({
  type: Schema.Literal("MemberExpression"),
  computed: Schema.Literal(false),
  property: Schema.Struct({
    type: Schema.Literal("Identifier"),
    name: Schema.Literal("select"),
  }),
});

const decodeSelect = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("CallExpression"),
    callee: SelectMemberSchema,
    arguments: Schema.Array(Schema.Unknown),
  }),
);

const decodeFields = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("ObjectExpression"),
    properties: Schema.Array(Schema.Unknown),
  }),
);

const decodeProperty = Schema.decodeUnknownOption(PropertySchema);

const decodeAggregate = Schema.decodeUnknownOption(AggregateCallSchema);

const aggregateNameOf = (field: unknown): Option.Option<Aggregate> =>
  pipe(
    decodeProperty(field),
    Option.flatMap((property) => decodeAggregate(property.value)),
    Option.map((call) => call.callee.name),
  );

const aggregatesOf = (fields: readonly unknown[]): readonly Aggregate[] =>
  pipe(fields, Arr.map(aggregateNameOf), Arr.getSomes);

const selectsBoth = (node: unknown): boolean =>
  pipe(
    decodeSelect(node),
    Option.flatMap((call) => Arr.head(call.arguments)),
    Option.flatMap(decodeFields),
    Option.map((fields) => aggregatesOf(fields.properties)),
    Option.exists((found) =>
      pipe(
        AGGREGATES,
        Arr.every((name) => Arr.contains(found, name)),
      ),
    ),
  );

/** @hime5 msch.separate-min-max.rule */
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
