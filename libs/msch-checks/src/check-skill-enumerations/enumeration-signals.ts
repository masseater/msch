import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { SKILLS_END, SKILLS_START } from "@r_masseater/msch-vocabulary";
import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { childrenOf, namesSkill, stringsIn } from "@r_masseater/msch-workspace/workspace";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { scriptOf, stringsOfScript } from "#/literal-strings/index.ts";

type ScriptTree = Parameters<typeof stringsOfScript>[0];

/** @hime5 msch.enumeration-signals.most-names-in-a-line */
const MOST_NAMES_IN_A_LINE = 3;

/** @hime5 msch.enumeration-signals.longest-row-run */
const LONGEST_ROW_RUN = 4;

/** @hime5 msch.enumeration-signals.most-values-for-a-flag */
const MOST_VALUES_FOR_A_FLAG = 2;

/** @hime5 msch.enumeration-signals.step */
const STEP = 1;

/** @hime5 msch.enumeration-signals.opened-fence */
const OPENED_FENCE = 1;

/** @hime5 msch.enumeration-signals.tail */
const TAIL = 1;

/** @hime5 msch.enumeration-signals.head */
const HEAD = 1;

/** @hime5 msch.enumeration-signals.nothing */
const NOTHING = 0;

/** @hime5 msch.enumeration-signals.vacant */
const VACANT = 0;

/** @hime5 msch.enumeration-signals.start */
const START = 0;

/** @hime5 msch.enumeration-signals.line-break */
const LINE_BREAK = "\n";

/** @hime5 msch.enumeration-signals.flag-prefix */
const FLAG_PREFIX = "--";

/** @hime5 msch.enumeration-signals.assignment */
const ASSIGNMENT = "=";

/** @hime5 msch.enumeration-signals.option-prefix */
const OPTION_PREFIX = "-";

/** @hime5 msch.enumeration-signals.command-prefix */
const COMMAND_PREFIX = "/";

/** @hime5 msch.enumeration-signals.plugin-separator */
const PLUGIN_SEPARATOR = ":";

/** @hime5 msch.enumeration-signals.name-characters */
const NAME_CHARACTERS = "abcdefghijklmnopqrstuvwxyz0123456789-";

/** @hime5 msch.enumeration-signals.signal */
export interface Signal {
  readonly line: number;
  readonly reason: string;
}

type Tree = ReturnType<typeof readGfm>;

type Node = Tree["children"][number];

/** @hime5 msch.enumeration-signals.line-range */
type LineRange = Readonly<{ from: number; to: number }>;

const lineNumberOf = (index: number): number => index + STEP;

const linesOf = (node: Node): LineRange =>
  Option.match(Option.fromNullishOr(node.position), {
    onNone: () => ({ from: NOTHING, to: NOTHING }),
    onSome: ({ start, end }) => ({ from: start.line, to: end.line }),
  });

const descendantsOf = (node: Node): readonly Node[] => {
  if ("children" in node) {
    return [node, ...pipe(node.children, Arr.flatMap(descendantsOf))];
  }
  return [node];
};

const rangeLines = ({ from, to }: LineRange): readonly number[] => {
  if (to < from) {
    return [];
  }
  return Arr.makeBy(to - from + STEP, (offset) => from + offset);
};

const mentions =
  (marker: string) =>
  (node: Node): boolean =>
    node.type === "html" && Str.includes(marker)(node.value);

const lineOfMarker =
  (marker: string) =>
  (nodes: readonly Node[]): readonly LineRange[] =>
    pipe(nodes, Arr.filter(mentions(marker)), Arr.map(linesOf));

/** @hime5 msch.enumeration-signals.marker-kind */
type MarkerKind = "start" | "end";

/** @hime5 msch.enumeration-signals.marker-event */
interface MarkerEvent {
  readonly kind: MarkerKind;
  readonly from: number;
  readonly to: number;
}

const eventRank = (kind: MarkerKind): number => {
  if (kind === "start") {
    return NOTHING;
  }
  return OPENED_FENCE;
};

const byFrom: Order.Order<MarkerEvent> = Order.mapInput(
  Order.Number,
  (event: MarkerEvent) => event.from,
);

const byEventRank: Order.Order<MarkerEvent> = Order.mapInput(Order.Number, (event: MarkerEvent) =>
  eventRank(event.kind),
);

const markerEventsOf = (nodes: readonly Node[]): readonly MarkerEvent[] => {
  const starts = pipe(
    lineOfMarker(SKILLS_START)(nodes),
    Arr.map(({ from, to }): MarkerEvent => ({ kind: "start", from, to })),
  );
  const ends = pipe(
    lineOfMarker(SKILLS_END)(nodes),
    Arr.map(({ from, to }): MarkerEvent => ({ kind: "end", from, to })),
  );
  return pipe([...starts, ...ends], Arr.sortBy(byFrom, byEventRank));
};

/** @hime5 msch.enumeration-signals.marker-state */
interface MarkerState {
  readonly stack: readonly number[];
  readonly ranges: readonly LineRange[];
}

const stepMarkerEvent = (state: MarkerState, event: MarkerEvent): MarkerState => {
  if (event.kind === "start") {
    return { stack: [...state.stack, event.from], ranges: state.ranges };
  }
  const top = Arr.last(state.stack);
  if (Option.isNone(top)) {
    return state;
  }
  const rest = Arr.dropRight(state.stack, TAIL);
  if (rest.length === VACANT) {
    return { stack: rest, ranges: [...state.ranges, { from: top.value, to: event.to }] };
  }
  return { stack: rest, ranges: state.ranges };
};

const generatedRanges = (nodes: readonly Node[], lastLine: number): readonly LineRange[] => {
  const initial: MarkerState = { stack: [], ranges: [] };
  const finalState = Arr.reduce(markerEventsOf(nodes), initial, stepMarkerEvent);
  const unclosed = pipe(
    finalState.stack,
    Arr.map((from): LineRange => ({ from, to: lastLine })),
  );
  return [...finalState.ranges, ...unclosed];
};

const codeLines = (nodes: readonly Node[]): readonly LineRange[] =>
  pipe(
    nodes,
    Arr.filter((node) => node.type === "code"),
    Arr.map(linesOf),
  );

const leadingName = (value: string): string => {
  const characters = pipe(
    Str.split("")(value),
    Arr.takeWhile((character) => Str.includes(character)(NAME_CHARACTERS)),
  );
  return Arr.join(characters, "");
};

const withoutCommandPrefix = (text: string): string => {
  if (Str.startsWith(COMMAND_PREFIX)(text)) {
    return Str.slice(COMMAND_PREFIX.length)(text);
  }
  return text;
};

const nameStartingWith = (text: string): string => {
  const command = withoutCommandPrefix(text);
  const plugin = leadingName(command);
  const rest = Str.slice(plugin.length)(command);
  const skill = pipe(
    Option.liftPredicate(rest, Str.startsWith(PLUGIN_SEPARATOR)),
    Option.map((qualified) => leadingName(Str.slice(PLUGIN_SEPARATOR.length)(qualified))),
    Option.filter(Str.isNonEmpty),
  );
  return Option.getOrElse(skill, () => plugin);
};

const childNodes = (node: Node): readonly Node[] => {
  if ("children" in node) {
    const children: readonly Node[] = node.children;
    return children;
  }
  return [];
};

const firstLeafText = (node: Node): Option.Option<string> => {
  if (node.type === "text" || node.type === "inlineCode") {
    return Option.some(node.value);
  }
  return pipe(childNodes(node), Arr.map(firstLeafText), Arr.getSomes, Arr.head);
};

const rowName = (node: Node): Option.Option<string> => {
  if (node.type === "listItem") {
    return pipe(
      Arr.head(node.children),
      Option.filter((child) => child.type === "paragraph"),
      Option.flatMap(firstLeafText),
      Option.map(nameStartingWith),
    );
  }
  if (node.type === "tableRow") {
    return pipe(
      Arr.head(node.children),
      Option.flatMap(firstLeafText),
      Option.map(nameStartingWith),
    );
  }
  return Option.none();
};

const entityRowLines = (nodes: readonly Node[], entities: readonly string[]): readonly number[] =>
  pipe(
    nodes,
    Arr.flatMap((node) =>
      pipe(
        rowName(node),
        Option.filter((name) => Arr.contains(entities, name)),
        Option.map(() => linesOf(node).from),
        Option.toArray,
      ),
    ),
  );

const isAutolinkNode = (node: Node): boolean => {
  if (node.type !== "link") {
    return false;
  }
  return Option.exists(
    Arr.head(node.children),
    (child) => child.type === "text" && child.value === node.url,
  );
};

const proseLeaves = (node: Node): readonly { readonly line: number; readonly text: string }[] => {
  if (
    node.type === "code" ||
    node.type === "html" ||
    node.type === "yaml" ||
    node.type === "definition" ||
    isAutolinkNode(node)
  ) {
    return [];
  }
  if (node.type === "text" || node.type === "inlineCode") {
    return [{ line: linesOf(node).from, text: node.value }];
  }
  return pipe(childNodes(node), Arr.flatMap(proseLeaves));
};

const proseTextByLine = (roots: readonly Node[]): ReadonlyMap<number, string> => {
  const byLine = new Map<number, string>();
  for (const { line, text } of pipe(roots, Arr.flatMap(proseLeaves))) {
    const previous = byLine.get(line) ?? "";
    byLine.set(line, `${previous} ${text}`);
  }
  return byLine;
};

const namesPerLine = (
  roots: readonly Node[],
  entities: readonly string[],
  skipped: ReadonlySet<number>,
): readonly Signal[] =>
  pipe(
    Arr.fromIterable(proseTextByLine(roots).entries()),
    Arr.flatMap(([line, text]) => {
      if (skipped.has(line)) {
        return [];
      }
      const named = pipe(
        entities,
        Arr.filter((entity) => namesSkill(entity)(text)),
      );
      return pipe(
        Option.liftPredicate(named, (found) => found.length > MOST_NAMES_IN_A_LINE),
        Option.map((found): Signal => ({
          line,
          reason: `names ${String(found.length)} skills or plugins in one line (${Arr.join(found, ", ")}); derive the set from the directories or the frontmatter instead`,
        })),
        Option.toArray,
      );
    }),
  );

const rowRuns = (
  count: number,
  rows: ReadonlySet<number>,
  skipped: ReadonlySet<number>,
): readonly Signal[] => {
  if (count <= NOTHING) {
    return [];
  }
  const runs = pipe(
    Arr.makeBy(count, lineNumberOf),
    Arr.scan(NOTHING, (run, line) =>
      pipe(
        Option.liftPredicate(run + STEP, () => rows.has(line) && !skipped.has(line)),
        Option.getOrElse(() => NOTHING),
      ),
    ),
    Arr.drop(HEAD),
  );
  return pipe(
    runs,
    Arr.flatMap((run, index) =>
      pipe(
        Option.liftPredicate(index, () => run === LONGEST_ROW_RUN + STEP),
        Option.map((at): Signal => ({
          line: lineNumberOf(at),
          reason: `${String(LONGEST_ROW_RUN + STEP)} or more rows in a row each start with a skill or plugin name; that table or list grows with every skill, so derive it`,
        })),
        Option.toArray,
      ),
    ),
  );
};

const valueAfter = (words: readonly string[], index: number): Option.Option<string> =>
  pipe(
    Arr.get(words, index + STEP),
    Option.filter((value) => !Str.startsWith(OPTION_PREFIX)(value)),
  );

const flagWithValue = (
  words: readonly string[],
  word: string,
  index: number,
): Option.Option<readonly [string, string]> => {
  if (!Str.startsWith(FLAG_PREFIX)(word)) {
    return Option.none();
  }
  const body = Str.slice(FLAG_PREFIX.length)(word);
  const at = Str.indexOf(ASSIGNMENT)(body);
  const flag = Option.match(at, {
    onNone: () => body,
    onSome: (found) => Str.slice(START, found)(body),
  });
  const given = pipe(
    at,
    Option.map((found) => Str.slice(found + ASSIGNMENT.length)(body)),
    Option.orElse(() => valueAfter(words, index)),
    Option.filter((value) => Str.isNonEmpty(value) && !Str.startsWith(OPTION_PREFIX)(value)),
  );
  return pipe(
    Option.liftPredicate(flag, Str.isNonEmpty),
    Option.flatMap((name) =>
      pipe(
        given,
        Option.map((value) => [`${FLAG_PREFIX}${name}`, value] as const),
      ),
    ),
  );
};

const repeatedFlags = (line: number, text: string): readonly Signal[] =>
  pipe(
    launchesIn(text),
    Arr.flatMap(({ words }) => {
      const pairs = pipe(
        words,
        Arr.map((word, index) => flagWithValue(words, word, index)),
        Arr.getSomes,
      );
      const byFlag = Arr.groupBy(pairs, ([flag]) => flag);
      return pipe(
        Rec.toEntries(byFlag),
        Arr.map(
          ([flag, found]) =>
            [
              flag,
              Arr.dedupe(
                pipe(
                  found,
                  Arr.map(([, value]) => value),
                ),
              ),
            ] as const,
        ),
        Arr.filter(([, values]) => values.length > MOST_VALUES_FOR_A_FLAG),
        Arr.map(([flag, values]): Signal => ({
          line,
          reason: `${flag} is given ${String(values.length)} different values by hand (${Arr.join(values, ", ")}); take the values from where they are defined`,
        })),
      );
    }),
  );

const flagsInNode = (node: Node): readonly Signal[] => {
  if (node.type === "inlineCode" || node.type === "code") {
    return repeatedFlags(linesOf(node).from, node.value);
  }
  return [];
};

const flagsInMarkdown = (nodes: readonly Node[]): readonly Signal[] =>
  pipe(nodes, Arr.flatMap(flagsInNode));

const markdownSignals = (entities: readonly string[], text: string): readonly Signal[] => {
  const lines = Str.split(LINE_BREAK)(text);
  const roots = readGfm(text).children;
  const nodes = pipe(roots, Arr.flatMap(descendantsOf));
  const skipped = new Set(
    pipe([...codeLines(nodes), ...generatedRanges(nodes, lines.length)], Arr.flatMap(rangeLines)),
  );
  const rows = new Set(entityRowLines(nodes, entities));
  return [
    ...namesPerLine(roots, entities, skipped),
    ...rowRuns(lines.length, rows, skipped),
    ...flagsInMarkdown(nodes),
  ];
};

const isNodeOfType =
  (type: string) =>
  (node: unknown): boolean =>
    Predicate.isReadonlyObject(node) && node["type"] === type;

const isStructure = (node: unknown): boolean =>
  isNodeOfType("ArrayExpression")(node) || isNodeOfType("ObjectExpression")(node);

const containsStructure = (node: unknown): boolean =>
  isStructure(node) || pipe(childrenOf(node), Arr.some(containsStructure));

const arraysIn = (node: unknown): readonly unknown[] => [
  ...Arr.filter([node], isNodeOfType("ArrayExpression")),
  ...pipe(childrenOf(node), Arr.flatMap(arraysIn)),
];

const elementsOf = (array: unknown): readonly unknown[] => {
  if (Predicate.isReadonlyObject(array) && Arr.isArray(array["elements"])) {
    const elements: readonly unknown[] = array["elements"];
    return elements;
  }
  return [];
};

const startOfNode = (node: unknown): number =>
  pipe(
    Option.liftPredicate(node, Predicate.isReadonlyObject),
    Option.flatMap((found) => Option.fromNullishOr(found["start"])),
    Option.filter(Predicate.isNumber),
    Option.getOrElse(() => NOTHING),
  );

const namesInArrays = (
  entities: readonly string[],
  program: unknown,
  source: string,
): readonly Signal[] =>
  pipe(
    arraysIn(program),
    Arr.filter((array) => !pipe(elementsOf(array), Arr.some(containsStructure))),
    Arr.flatMap((array) => {
      const named = pipe(
        elementsOf(array),
        Arr.filter((element) =>
          pipe(
            stringsIn(element),
            Arr.some(({ text }) => Arr.contains(entities, text)),
          ),
        ),
      );
      return pipe(
        Option.liftPredicate(named, (found) => found.length > MOST_NAMES_IN_A_LINE),
        Option.map((found): Signal => ({
          line: positionOf(source)(startOfNode(array)).line,
          reason: `an array lists ${String(found.length)} skills or plugins by name; read the directories instead`,
        })),
        Option.toArray,
      );
    }),
  );

const flagsInStrings = (script: ScriptTree, source: string): readonly Signal[] =>
  pipe(
    stringsOfScript(script),
    Arr.filter(({ text }) => Str.includes(FLAG_PREFIX)(text)),
    Arr.flatMap(({ text, index }) => repeatedFlags(positionOf(source)(index).line, text)),
  );

const scriptSignals = (
  entities: readonly string[],
  file: string,
  source: string,
): Effect.Effect<readonly Signal[]> =>
  scriptOf(file, source).pipe(
    Effect.map(
      Option.match({
        onNone: (): readonly Signal[] => [],
        onSome: (script) => [
          ...namesInArrays(entities, script.program, source),
          ...flagsInStrings(script, source),
        ],
      }),
    ),
  );

/** @internal */
export const enumerationSignals =
  (entities: readonly string[]) =>
  (file: string, text: string): Effect.Effect<readonly Signal[]> => {
    if (Str.endsWith(MARKDOWN_EXTENSION)(file)) {
      return Effect.succeed(markdownSignals(entities, text));
    }
    return scriptSignals(entities, file, text);
  };
