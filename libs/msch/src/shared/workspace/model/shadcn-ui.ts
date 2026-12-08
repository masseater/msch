import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { prefixed, withoutRelative } from "./workspace-patterns.ts";

/** @hime5 msch.shadcn-ui.shadcn-file Config file where shadcn records where its generated UI components go. */
const SHADCN_FILE = "components.json";

/** @hime5 msch.shadcn-ui.wildcard Wildcard of a subpath import pattern. */
const WILDCARD = "*";

/** @hime5 msch.shadcn-ui.everything Suffix that makes a directory glob cover everything inside it. */
const EVERYTHING = "/**";

const ShadcnConfig = Schema.Struct({ aliases: Schema.Struct({ ui: Schema.String }) });

const decodeImports = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.String));

const decodeShadcnConfig = Schema.decodeUnknownOption(Schema.fromJsonString(ShadcnConfig));

const withoutWildcard = Str.replace(WILDCARD, "");

const importTarget =
  (alias: string) =>
  ([key, target]: readonly [string, string]): Option.Option<string> => {
    if (!Str.endsWith(WILDCARD)(key)) {
      return Option.some(target).pipe(Option.filter(() => key === alias));
    }
    const prefix = withoutWildcard(key);
    if (!Str.startsWith(prefix)(alias)) {
      return Option.none();
    }
    return Option.some(`${withoutWildcard(target)}${Str.slice(prefix.length)(alias)}`);
  };

const resolvedAlias = (
  imports: Readonly<Record<string, string>>,
  alias: string,
): Option.Option<string> =>
  pipe(Rec.toEntries(imports), Arr.findFirst(importTarget(alias)), Option.map(withoutRelative));

export type ShadcnUi = Readonly<{
  file: string;
  alias: string;
  target: Option.Option<string>;
}>;

export const shadcnUiOf = Effect.fn("shadcnUiOf")(function* shadcnUiOf(
  root: string,
  directory: string,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, directory, SHADCN_FILE);
  const configText = yield* files.readFile(file);
  const manifestText = yield* files.readFile(files.join(root, directory, PACKAGE_JSON_FILE));
  const imports = pipe(
    manifestText,
    Option.flatMap(decodePackageJson),
    Option.flatMap((manifest) => decodeImports(manifest.imports)),
  );
  return pipe(
    configText,
    Option.flatMap(decodeShadcnConfig),
    Option.map(({ aliases }): ShadcnUi => ({
      file,
      alias: aliases.ui,
      target: pipe(
        imports,
        Option.flatMap((map) => resolvedAlias(map, aliases.ui)),
      ),
    })),
  );
});

export const shadcnUiIn = Effect.fn("shadcnUiIn")(function* shadcnUiIn(
  root: string,
  directory: string,
) {
  const found = yield* shadcnUiOf(root, directory);
  return pipe(
    found,
    Option.map(
      ({ alias, target }) =>
        `${target.pipe(
          Option.getOrElse(() => alias),
          prefixed(directory),
        )}${EVERYTHING}`,
    ),
  );
});
