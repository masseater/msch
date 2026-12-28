import { fieldsOf } from "@r_masseater/msch-workspace/package";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Option, Record as Rec, Schema, pipe } from "effect";
import { parseDocument } from "yaml";

type Fields = ReturnType<typeof fieldsOf>;

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.pinned-config-dependencies.rule */
const RULE: RuleName = "pinned-config-dependency";

/** @hime5 msch.pinned-config-dependencies.section */
const SECTION = "configDependencies";

/** @hime5 msch.pinned-config-dependencies.start */
const Start = Schema.Tuple([Schema.Finite]);

/** @hime5 msch.pinned-config-dependencies.written-entry */
const WrittenEntry = Schema.Struct({
  key: Schema.Struct({ value: Schema.String }),
  value: Schema.Struct({
    value: Schema.String,
    range: Schema.TupleWithRest(Start, [Schema.Finite]),
  }),
});

/** @hime5 msch.pinned-config-dependencies.section-node */
const SectionNode = Schema.Struct({ items: Schema.Array(Schema.Unknown) });

const decodeSection = Schema.decodeUnknownOption(SectionNode);

const decodeWritten = Schema.decodeUnknownOption(WrittenEntry);

const catalogNames = (settings: Fields): readonly string[] =>
  pipe(
    [settings["catalog"], ...Rec.values(fieldsOf(settings["catalogs"]))],
    Arr.flatMap((catalog) => Rec.keys(fieldsOf(catalog))),
  );

const flagged = problemAtPosition(RULE);

const messageOf = (name: string, version: string): string =>
  `\`${name}\` writes \`${version}\` here and in the catalog. Renovate raises only the catalog and \`${SECTION}\` does not accept \`catalog:\`, so put an anchor on the catalog entry (\`"${name}": &name ${version}\`) and write \`*name\` here. \`pnpm update\` can turn the alias back into a version.`;

export const pinnedConfigDependencies = (
  file: string,
  source: string,
  settings: Fields,
): readonly Problem[] => {
  const cataloged = catalogNames(settings);
  const at = positionOf(source);
  return pipe(
    decodeSection(parseDocument(source).get(SECTION, true)),
    Option.match({ onNone: () => [], onSome: ({ items }) => items }),
    Arr.map((item) => decodeWritten(item)),
    Arr.getSomes,
    Arr.filter(({ key }) => Arr.contains(cataloged, key.value)),
    Arr.map(({ key, value }): Problem => {
      const [start] = value.range;
      return flagged(file, at(start), messageOf(key.value, value.value));
    }),
  );
};
