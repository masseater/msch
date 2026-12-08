import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import baselineJs from "eslint-plugin-baseline-js";

/**
 * Upstream rule of eslint-plugin-baseline-js that reports web features newer than the chosen
 * Baseline.
 * @hime5 msch.baseline-rules.use-baseline
 */
const useBaseline = pipe(
  Rec.get(baselineJs.rules, "use-baseline"),
  Option.getOrThrowWith(() => new TypeError("eslint-plugin-baseline-js has no use-baseline rule")),
);

/**
 * Position of the rule context among the parameters of a rule's create function.
 * @hime5 msch.baseline-rules.context-parameter
 */
const CONTEXT = 0;

/**
 * Position of the report descriptor among the parameters of a context's report function.
 * @hime5 msch.baseline-rules.descriptor-parameter
 */
const DESCRIPTOR = 0;

/**
 * Number of the first line in ESLint locations, which count lines from one.
 * @hime5 msch.baseline-rules.first-line
 */
const FIRST_LINE = 1;

/**
 * Lowest column a member name can start at on a line.
 * @hime5 msch.baseline-rules.first-index
 */
const FIRST_INDEX = 0;

/**
 * Step from the last column before a match to the first column it could start at.
 * @hime5 msch.baseline-rules.next
 */
const NEXT = 1;

/** Upstream use-baseline rule module, whose shape the guarded rule keeps. */
type RuleModule = typeof useBaseline;

/** Context ESLint gives the use-baseline rule when it runs. */
type Context = Parameters<RuleModule["create"]>[typeof CONTEXT];

/** Report the use-baseline rule hands to its context. */
type Descriptor = Parameters<Context["report"]>[typeof DESCRIPTOR];

/**
 * Matches feature detection written as a quoted member name in an owner, such as "share" in
 * navigator.
 * @hime5 msch.baseline-rules.detection
 */
const DETECTION = /["'](?<name>[\w$]+)["']\s+in\s+(?<owner>[\w$.]+)/gu;

/** Lists every owner and member pair a source file guards with feature detection. */
const detectedIn = (text: string): readonly string[] =>
  pipe(
    Arr.fromIterable(Str.matchAll(DETECTION)(text)),
    Arr.flatMap(({ groups }) =>
      pipe(
        Option.fromUndefinedOr(groups),
        Option.map(({ name, owner }) => `${String(owner)}.${String(name)}`),
        Option.toArray,
      ),
    ),
  );

/** Text of the line a report points at and the column it starts at. */
type Position = Readonly<{ line: string; column: number }>;

/** Finds the line text and column a report points at, when it names a node. */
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

/** Tells whether a feature-detected member sits over the reported column. */
const covers =
  ({ line, column }: Position) =>
  (member: string): boolean =>
    pipe(
      Arr.range(Math.max(FIRST_INDEX, column - member.length + NEXT), column),
      Arr.some((index) => Str.startsWith(member, index)(line)),
    );

/**
 * Tells whether a reported spot falls on a member the file already guards with feature detection.
 */
const isDetected = (detected: readonly string[], position: Option.Option<Position>): boolean =>
  Option.exists(position, (found) => pipe(detected, Arr.some(covers(found))));

/**
 * Wraps a rule context so reports on feature-detected members are dropped and the rest pass
 * through.
 */
const reportingUndetected = (context: Context): Context => {
  const detected = detectedIn(context.sourceCode.text);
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

/**
 * use-baseline that stays quiet about features the code checks for before using.
 * @hime5 msch.baseline-rules.guarded-use-baseline
 */
const guardedUseBaseline: RuleModule = {
  ...useBaseline,
  create: (context) => useBaseline.create(reportingUndetected(context)),
};

/**
 * Baseline plugin with use-baseline swapped for the guarded version, as the lint preset loads it.
 * @hime5 msch.baseline-rules.baseline-rules
 */
const baselineRules: typeof baselineJs = {
  ...baselineJs,
  rules: { ...baselineJs.rules, "use-baseline": guardedUseBaseline },
};

export default baselineRules;
