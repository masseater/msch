import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";
import { isMap, isScalar } from "yaml";
import type { YAMLMap } from "yaml";

import { callsIn, missingOf } from "./served-inputs.ts";
import type { Agreed, Call, Catalog } from "./served-inputs.ts";
import { applyEdits, lineStart } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

/** @hime5 msch.fill-inputs.indent One YAML indentation level under a with block. */
const INDENT = "  ";
/** @hime5 msch.fill-inputs.newline The end of a line in a workflow file. */
const NEWLINE = "\n";
/** @hime5 msch.fill-inputs.previous The step back from an offset to the character before it. */
const PREVIOUS = 1;
/** @hime5 msch.fill-inputs.value-end The index of the end offset in the range of a YAML value. */
const VALUE_END = 1;

/** @internal */
export interface Known {
  readonly catalog: Catalog;
  readonly own: Agreed;
}

interface Insertion {
  readonly at: number;
  readonly lines: readonly string[];
}

interface Section {
  readonly key: string;
  readonly entries: readonly (readonly [string, string])[];
}

const columnAt = (source: string, offset: number): number => offset - lineStart({ source, offset });

const firstKeyColumn = (source: string, map: YAMLMap): Option.Option<number> =>
  pipe(
    Arr.head(map.items),
    Option.flatMap(({ key }) => Option.liftPredicate(key, isScalar)),
    Option.flatMapNullishOr(({ range }) => range),
    Option.map(([start]) => columnAt(source, start)),
  );

const valueEnd = (map: YAMLMap): Option.Option<number> =>
  pipe(
    Option.fromNullishOr(map.range),
    Option.map((range) => range[VALUE_END]),
  );

const padOf = (width: number): string => pipe(" ", Str.repeat(width));

const entryLines = (pad: string, entries: Section["entries"]): readonly string[] =>
  pipe(
    entries,
    Arr.map(([name, value]) => `${pad}${name}: ${value}`),
  );

const intoExisting = (source: string, map: YAMLMap, section: Section): Option.Option<Insertion> =>
  Option.zipWith(valueEnd(map), firstKeyColumn(source, map), (at, column) => ({
    at,
    lines: entryLines(padOf(column), section.entries),
  }));

const asNew = (source: string, owner: YAMLMap, section: Section): Option.Option<Insertion> =>
  Option.zipWith(valueEnd(owner), firstKeyColumn(source, owner), (at, column) => {
    const pad = padOf(column);
    return {
      at,
      lines: [`${pad}${section.key}:`, ...entryLines(`${pad}${INDENT}`, section.entries)],
    };
  });

const isBlock = (map: YAMLMap): boolean =>
  !(map.flow ?? false) && Arr.isReadonlyArrayNonEmpty(map.items);

const insertionOf =
  (source: string, owner: YAMLMap) =>
  (section: Section): Option.Option<Insertion> => {
    if (Arr.isReadonlyArrayEmpty(section.entries)) {
      return Option.none();
    }
    const existing = owner.get(section.key, true);
    if (isMap(existing) && isBlock(existing)) {
      return intoExisting(source, existing, section);
    }
    if (owner.has(section.key)) {
      return Option.none();
    }
    return asNew(source, owner, section);
  };

/** @internal */
export const valueFor =
  (known: Known, target: string) =>
  (name: string): Option.Option<readonly [string, string]> =>
    pipe(
      Rec.get(known.own, target),
      Option.flatMap(Rec.get(name)),
      Option.orElse(() =>
        pipe(
          Rec.get(known.catalog, target),
          Option.flatMap(({ values }) => Rec.get(values, name)),
        ),
      ),
      Option.map((value) => [name, value] as const),
    );

const secretFor = (name: string): readonly [string, string] => [name, `\${{ secrets.${name} }}`];

const sectionsOf = (known: Known, call: Call): readonly Section[] =>
  Option.match(Rec.get(known.catalog, call.target), {
    onNone: (): readonly Section[] => [],
    onSome: ({ declared }) => {
      const missing = missingOf(call, declared);
      return [
        {
          key: "with",
          entries: pipe(missing.inputs, Arr.map(valueFor(known, call.target)), Arr.getSomes),
        },
        { key: "secrets", entries: pipe(missing.secrets, Arr.map(secretFor)) },
      ];
    },
  });

const textOf = (source: string, { at, lines }: Insertion): string => {
  const ends = pipe(source, Str.slice(at - PREVIOUS, at)) === NEWLINE;
  if (ends) {
    return pipe(
      lines,
      Arr.map((line) => `${line}${NEWLINE}`),
      Arr.join(""),
    );
  }
  return `${NEWLINE}${Arr.join(lines, NEWLINE)}`;
};

const mergedAt =
  (source: string) =>
  (group: readonly Insertion[]): readonly Edit[] =>
    pipe(
      Arr.head(group),
      Option.map(({ at }) => ({
        start: at,
        end: at,
        text: textOf(source, {
          at,
          lines: pipe(
            group,
            Arr.flatMap(({ lines }) => lines),
          ),
        }),
      })),
      Option.toArray,
    );

const merged = (source: string, insertions: readonly Insertion[]): readonly Edit[] =>
  pipe(
    insertions,
    Arr.groupBy(({ at }) => String(at)),
    Rec.values,
    Arr.flatMap(mergedAt(source)),
  );

/** @internal */
export const fillInputs = (source: string, known: Known): string => {
  const insertions = pipe(
    callsIn(source),
    Arr.filter(({ pinned }) => pinned),
    Arr.flatMap((call) =>
      pipe(sectionsOf(known, call), Arr.map(insertionOf(source, call.owner)), Arr.getSomes),
    ),
  );
  return applyEdits({ source, edits: merged(source, insertions) });
};
