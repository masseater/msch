import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isNode, parseDocument } from "yaml";
import type { Pair, Range } from "yaml";

import type { TemplateWorkflow } from "./template-workflows.ts";
import { applyEdits, lineStart, scalarText } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/** @hime5 msch.apply-template.last-newline End of copied text, optionally after a newline, so it can be made to end with exactly one. */
const LAST_NEWLINE = /\n?$/u;

/** @hime5 msch.apply-template.newline Line break that copied inputs are made to end with. */
const NEWLINE = "\n";

interface Span {
  readonly start: number;
  readonly end: number;
}

/** @internal */
export interface Workflow {
  readonly templates: readonly TemplateWorkflow[];
  readonly name: string;
  readonly source: string;
}

const rangeOf = (node: unknown): Option.Option<Range> =>
  pipe(
    Option.liftPredicate(node, isNode),
    Option.flatMapNullishOr(({ range }) => range),
  );

const jobNamed = (source: string, name: string): Option.Option<Pair> =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("jobs", true), isMap),
    Option.flatMap(({ items }) => Arr.findFirst(items, ({ key }) => scalarText(key) === name)),
  );

const pairSpan = (source: string, pair: Pair): Option.Option<Span> =>
  Option.all({
    start: Option.map(rangeOf(pair.key), ([offset]) => lineStart({ source, offset })),
    end: Option.map(rangeOf(pair.value), ([, end]) => end),
  });

const fieldOfJob = (source: string, job: string, field: string): Option.Option<Pair> =>
  pipe(
    jobNamed(source, job),
    Option.flatMap(({ value }) => Option.liftPredicate(value, isMap)),
    Option.flatMap(({ items }) => Arr.findFirst(items, ({ key }) => scalarText(key) === field)),
  );

const inputsSpan = (source: string, job: string): Option.Option<Span> =>
  pipe(
    fieldOfJob(source, job, "with"),
    Option.flatMap((pair) => pairSpan(source, pair)),
  );

const ownInputsEdit =
  (template: string, existing: string) =>
  (job: string): Option.Option<Edit> =>
    pipe(
      Option.all({ into: inputsSpan(template, job), from: inputsSpan(existing, job) }),
      Option.map(({ into, from }) => ({
        start: into.start,
        end: into.end,
        text: pipe(existing, Str.slice(from.start, from.end), Str.replace(LAST_NEWLINE, NEWLINE)),
      })),
    );

const applied = (template: TemplateWorkflow, existing: string): string => {
  const edits = pipe(
    template.ownInputs,
    Arr.map(ownInputsEdit(template.source, existing)),
    Arr.getSomes,
  );
  return applyEdits({ source: template.source, edits });
};

/** @internal */
export const fromTemplate = ({ templates, name, source }: Workflow): string =>
  pipe(
    templates,
    Arr.findFirst((template) => template.name === name),
    Option.match({
      onNone: () => source,
      onSome: (template) => applied(template, source),
    }),
  );
