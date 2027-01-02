import {
  JSON_EXTENSION,
  MARKDOWN_EXTENSION,
  PACKAGE_JSON_FILE,
  SCRIPT_EXTENSIONS,
  VITE_CONFIG_FILE,
} from "@r_masseater/glossary";
import {
  JSONC_EXTENSION,
  JSX_MODULE_EXTENSIONS,
  TOML_EXTENSION,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { workspaceConfigs } from "@r_masseater/msch-workspace/package";
import { literalOf, nestedValues } from "@r_masseater/msch-workspace/workspace";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "vite-plus";

/** @hime5 msch.owner-names.skipped-files */
const SKIPPED_FILES = new Set([PACKAGE_JSON_FILE, VITE_CONFIG_FILE, "renovate.json"]);

/** @hime5 msch.owner-names.text-extensions */
const TEXT_EXTENSIONS = new Set([
  ...SCRIPT_EXTENSIONS,
  ...JSX_MODULE_EXTENSIONS,
  JSON_EXTENSION,
  JSONC_EXTENSION,
  MARKDOWN_EXTENSION,
  ...YAML_EXTENSIONS,
  TOML_EXTENSION,
]);

/** @internal */
export const isCheckedOwnerFile = (base: string): boolean =>
  TEXT_EXTENSIONS.has(extname(base)) && !SKIPPED_FILES.has(base);

/** @hime5 msch.any-owner-config.preset */
const ANY_OWNER_PRESET: readonly [string, string] = ["presets", "any-owner"];

/** @hime5 msch.any-owner-config.single-concurrency */
const SINGLE_CONCURRENCY = 1;

const isAnyOwner = (program: unknown): boolean =>
  pipe(
    nestedValues(ANY_OWNER_PRESET)(program),
    Arr.some((value) => Option.contains(literalOf(value), true)),
  );

/** @internal */
export const anyOwnerDirectories = Effect.fn(function* anyOwnerDirectories(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* workspaceConfigs(root);
  const found = yield* Effect.forEach(
    names,
    Effect.fn(function* checkAnyOwnerConfig(name: string) {
      const file = files.join(root, name);
      const source = yield* files.readFile(file);
      if (Option.isNone(source)) {
        return Option.none<string>();
      }
      const parsed = yield* Effect.promise(() => parse(file, source.value, { lang: "ts" }));
      return Option.liftPredicate(files.dirname(file), () => isAnyOwner(parsed.program));
    }),
    { concurrency: SINGLE_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
