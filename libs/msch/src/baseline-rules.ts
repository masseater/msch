import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import baselineJs from "eslint-plugin-baseline-js";

/** @hime5 msch.baseline-rules.use-baseline */
const useBaseline = pipe(
  Rec.get(baselineJs.rules, "use-baseline"),
  Option.getOrThrowWith(() => new TypeError("eslint-plugin-baseline-js has no use-baseline rule")),
);

/** @hime5 msch.baseline-rules.context-parameter */
const CONTEXT = 0;

/** @hime5 msch.baseline-rules.descriptor-parameter */
const DESCRIPTOR = 0;

/** @hime5 msch.baseline-rules.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.baseline-rules.first-index */
const FIRST_INDEX = 0;

/** @hime5 msch.baseline-rules.next */
const NEXT = 1;

type RuleModule = typeof useBaseline;

type Context = Parameters<RuleModule["create"]>[typeof CONTEXT];

type Descriptor = Parameters<Context["report"]>[typeof DESCRIPTOR];

const ownerPathOf = (node: unknown): Option.Option<string> => {
  if (!Predicate.isReadonlyObject(node)) {
    return Option.none();
  }
  if (node["type"] === "Identifier" && Predicate.isString(node["name"])) {
    return Option.some(node["name"]);
  }
  if (
    node["type"] === "MemberExpression" &&
    node["computed"] !== true &&
    Predicate.isReadonlyObject(node["property"]) &&
    node["property"]["type"] === "Identifier" &&
    Predicate.isString(node["property"]["name"])
  ) {
    const propertyName = node["property"]["name"];
    return pipe(
      ownerPathOf(node["object"]),
      Option.map((objectPath) => `${objectPath}.${propertyName}`),
    );
  }
  return Option.none();
};

const ownDetectedInNode = (node: Readonly<Record<string, unknown>>): readonly string[] => {
  if (
    node["type"] !== "BinaryExpression" ||
    node["operator"] !== "in" ||
    !Predicate.isReadonlyObject(node["left"]) ||
    node["left"]["type"] !== "Literal"
  ) {
    return [];
  }
  const literalValue = node["left"]["value"];
  if (!Predicate.isString(literalValue)) {
    return [];
  }
  return pipe(
    ownerPathOf(node["right"]),
    Option.map((owner) => `${owner}.${literalValue}`),
    Option.toArray,
  );
};

const detectedInNode = (node: unknown): readonly string[] => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.flatMap(detectedInNode));
  }
  if (!Predicate.isReadonlyObject(node) || !Predicate.isString(node["type"])) {
    return [];
  }
  const own = ownDetectedInNode(node);
  const nested = pipe(
    Rec.toEntries(node),
    Arr.filter(([key]) => key !== "parent" && key !== "loc" && key !== "range"),
    Arr.flatMap(([, value]) => detectedInNode(value)),
  );
  return [...own, ...nested];
};

/** @hime5 msch.baseline-rules.position */
type Position = Readonly<{ line: string; column: number }>;

const positionOf = (context: Context, descriptor: Descriptor): Option.Option<Position> =>
  pipe(
    Option.liftPredicate(descriptor, (found) => "node" in found),
    Option.flatMap(({ node }) => Option.fromNullishOr(node.loc)),
    Option.flatMap(({ start }) =>
      pipe(
        Arr.get(context.sourceCode.lines, start.line - FIRST_LINE),
        Option.map((line): Position => ({ line, column: start.column })),
      ),
    ),
  );

const covers =
  ({ line, column }: Position) =>
  (member: string): boolean =>
    pipe(
      Arr.range(Math.max(FIRST_INDEX, column - member.length + NEXT), column),
      Arr.some((index) => Str.startsWith(member, index)(line)),
    );

const isDetected = (detected: readonly string[], position: Option.Option<Position>): boolean =>
  Option.exists(position, (found) => pipe(detected, Arr.some(covers(found))));

const reportingUndetected = (context: Context): Context => {
  const detected = detectedInNode(context.sourceCode.ast);
  return {
    get id(): Context["id"] {
      return context.id;
    },
    get options(): unknown[] {
      return Arr.fromIterable<unknown>(context.options);
    },
    get settings(): Context["settings"] {
      return context.settings;
    },
    get languageOptions(): Context["languageOptions"] {
      return context.languageOptions;
    },
    get sourceCode(): Context["sourceCode"] {
      return context.sourceCode;
    },
    get cwd(): Context["cwd"] {
      return context.cwd;
    },
    get filename(): Context["filename"] {
      return context.filename;
    },
    get physicalFilename(): Context["physicalFilename"] {
      return context.physicalFilename;
    },
    report: (descriptor): void => {
      if (!isDetected(detected, positionOf(context, descriptor))) {
        context.report(descriptor);
      }
    },
  };
};

/** @hime5 msch.baseline-rules.guarded-use-baseline */
const guardedUseBaseline: RuleModule = {
  ...useBaseline,
  create: (context) => useBaseline.create(reportingUndetected(context)),
};

/** @hime5 msch.baseline-rules.baseline-rules */
const baselineRules: typeof baselineJs = {
  ...baselineJs,
  rules: { ...baselineJs.rules, "use-baseline": guardedUseBaseline },
};

export default baselineRules;
