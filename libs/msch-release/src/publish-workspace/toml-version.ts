import { tomlEntries, tomlTables } from "@r_masseater/msch-workspace/toml-entries";
import { Array as Arr, Option, Predicate, Schema, String as Str, pipe } from "effect";
import type { AST } from "toml-eslint-parser";
import { parseTOML } from "toml-eslint-parser";

/** @hime5 msch.toml-version.package-section */
const PACKAGE_SECTION = "package";

/** @hime5 msch.toml-version.name-key */
const NAME_KEY = "name";

/** @hime5 msch.toml-version.version-key */
const VERSION_KEY = "version";

/** @hime5 msch.toml-version.start */
const START = 0;

/** @hime5 msch.toml-version.single-key */
const SINGLE_KEY = 1;

/** @hime5 msch.toml-version.encode-string */
const encodeJsonString = Schema.encodeOption(Schema.fromJsonString(Schema.String));

const keyNameOf = (node: AST.TOMLKeyValue): Option.Option<string> => {
  if (node.key.keys.length !== SINGLE_KEY) {
    return Option.none();
  }
  const [first] = node.key.keys;
  if (Predicate.isUndefined(first)) {
    return Option.none();
  }
  if (first.type === "TOMLBare") {
    return Option.some(first.name);
  }
  return Option.some(first.value);
};

const stringValueOf = (
  node: AST.TOMLKeyValue,
): Option.Option<{ readonly value: string; readonly range: readonly [number, number] }> => {
  if (node.value.type !== "TOMLValue" || node.value.kind !== "string") {
    return Option.none();
  }
  return Option.some({ value: node.value.value, range: node.value.range });
};

const fieldIn = (
  table: AST.TOMLTable,
  field: string,
): Option.Option<{ readonly value: string; readonly range: readonly [number, number] }> =>
  pipe(
    table.body,
    Arr.findFirst((entry) => Option.exists(keyNameOf(entry), (name) => name === field)),
    Option.flatMap(stringValueOf),
  );

const tablesIn = (text: string): readonly AST.TOMLTable[] =>
  pipe(
    Option.liftThrowable(() => parseTOML(text))(),
    Option.map(tomlTables),
    Option.getOrElse((): readonly AST.TOMLTable[] => []),
  );

const replaceRange = (
  text: string,
  [start, end]: readonly [number, number],
  replacement: string,
): Option.Option<string> =>
  pipe(
    encodeJsonString(replacement),
    Option.map((encoded) => `${Str.slice(START, start)(text)}${encoded}${Str.slice(end)(text)}`),
  );

const packageTableIn = (text: string): Option.Option<ReturnType<typeof tablesIn>[number]> =>
  pipe(
    tablesIn(text),
    Arr.findFirst(
      (table) =>
        table.resolvedKey.length === SINGLE_KEY && table.resolvedKey[START] === PACKAGE_SECTION,
    ),
  );

const entryByPath = (
  text: string,
  targetPath: readonly string[],
): Option.Option<{ readonly value: string; readonly range: readonly [number, number] }> =>
  pipe(
    Option.liftThrowable(() => parseTOML(text))(),
    Option.map(tomlEntries),
    Option.flatMap(
      Arr.findFirst(
        ({ path }) =>
          path.length === targetPath.length &&
          pipe(
            path,
            Arr.every((part, index) => part === targetPath[index]),
          ),
      ),
    ),
    Option.flatMap(({ pair }) => stringValueOf(pair)),
  );

const packageFieldIn = (
  text: string,
  field: string,
): Option.Option<{ readonly value: string; readonly range: readonly [number, number] }> =>
  pipe(
    packageTableIn(text),
    Option.flatMap((table) => fieldIn(table, field)),
    Option.orElse(() => entryByPath(text, [PACKAGE_SECTION, field])),
  );

const replaceFieldVersion = (
  text: string,
  found: Option.Option<{ readonly value: string; readonly range: readonly [number, number] }>,
  change: { readonly from: string; readonly to: string },
): string =>
  pipe(
    found,
    Option.filter(({ value }) => value === change.from),
    Option.flatMap(({ range }) => replaceRange(text, range, change.to)),
    Option.getOrElse(() => text),
  );

const replaceTableVersion = (
  text: string,
  table: Option.Option<ReturnType<typeof tablesIn>[number]>,
  change: { readonly from: string; readonly to: string },
): string =>
  replaceFieldVersion(
    text,
    pipe(
      table,
      Option.flatMap((found) => fieldIn(found, VERSION_KEY)),
    ),
    change,
  );

/** @internal */
export const packageNameIn = (text: string): Option.Option<string> =>
  pipe(
    packageFieldIn(text, NAME_KEY),
    Option.map(({ value }) => value),
  );

/** @internal */
export const replacePackageVersion = (text: string, from: string, to: string): string =>
  replaceFieldVersion(text, packageFieldIn(text, VERSION_KEY), { from, to });

/** @internal */
export const replaceLockedPackageVersion = (
  ...[text, crate, from, to]: readonly [text: string, crate: string, from: string, to: string]
): string =>
  replaceTableVersion(
    text,
    pipe(
      tablesIn(text),
      Arr.filter((table) => table.resolvedKey[START] === PACKAGE_SECTION),
      Arr.findFirst((table) =>
        Option.exists(fieldIn(table, NAME_KEY), ({ value }) => value === crate),
      ),
    ),
    { from, to },
  );
