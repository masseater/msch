import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { decodePackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";

import { prefixed, withoutRelative } from "./workspace-patterns.ts";

/**
 * Config file where shadcn records where its generated UI components go.
 * @hime5 msch.shadcn-ui.shadcn-file
 */
const SHADCN_FILE = "components.json";

/**
 * Wildcard of a subpath import pattern.
 * @hime5 msch.shadcn-ui.wildcard
 */
const WILDCARD = "*";

/**
 * Suffix that makes a directory glob cover everything inside it.
 * @hime5 msch.shadcn-ui.everything
 */
const EVERYTHING = "/**";

/** Shape of the shadcn config, read only for the alias of the UI components. */
const ShadcnConfig = Schema.Struct({ aliases: Schema.Struct({ ui: Schema.String }) });

/** Reads the subpath imports of a manifest. */
const decodeImports = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.String));

/** Reads the UI alias from a shadcn config. */
const decodeShadcnConfig = Schema.decodeUnknownOption(Schema.fromJsonString(ShadcnConfig));

/** Drops the wildcard from a subpath import pattern, leaving its prefix. */
const withoutWildcard = Str.replace(WILDCARD, "");

/** Resolves an alias through one subpath import entry, exact or with a wildcard. */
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

/** Resolves the UI alias through a manifest's subpath imports to a directory. */
const resolvedAlias = (
  imports: Readonly<Record<string, string>>,
  alias: string,
): Option.Option<string> =>
  pipe(Rec.toEntries(imports), Arr.findFirst(importTarget(alias)), Option.map(withoutRelative));

/**
 * Where a workspace keeps its shadcn components: the config file, the alias and the directory it
 * resolves to.
 */
export type ShadcnUi = Readonly<{
  file: string;
  alias: string;
  target: Option.Option<string>;
}>;

/** Reads where a workspace keeps its shadcn components, if it uses shadcn. */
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

/** Finds the directory of a workspace's generated shadcn components, which checks leave alone. */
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
