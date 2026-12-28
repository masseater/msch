import {
  MARKDOWN_EXTENSION,
  PACKAGE_JSON_FILE,
  SCRIPT_EXTENSIONS,
  VITE_CONFIG_FILE,
} from "@r_masseater/glossary";
import {
  JSX_MODULE_EXTENSIONS,
  JSONC_EXTENSION,
  YAML_EXTENSIONS,
} from "@r_masseater/msch-vocabulary";
import { workspaceConfigs } from "@r_masseater/msch-workspace/package";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";
import { extname } from "pathe";
import { parse } from "vite-plus";

/** @internal */
export { VITE_CONFIG_FILE as CONFIG_FILE } from "@r_masseater/glossary";

/** @hime5 msch.owner-names.skipped-files */
const SKIPPED_FILES = new Set([PACKAGE_JSON_FILE, VITE_CONFIG_FILE, "renovate.json"]);

/** @hime5 msch.owner-names.text-extensions */
const TEXT_EXTENSIONS = new Set([
  ...SCRIPT_EXTENSIONS,
  ...JSX_MODULE_EXTENSIONS,
  ".json",
  JSONC_EXTENSION,
  MARKDOWN_EXTENSION,
  ...YAML_EXTENSIONS,
  ".toml",
]);

/** @internal */
export const isCheckedOwnerFile = (base: string): boolean =>
  TEXT_EXTENSIONS.has(extname(base)) && !SKIPPED_FILES.has(base);

/** @hime5 msch.any-owner-config.any-owner-key */
const ANY_OWNER_KEY = "anyOwner";

/** @hime5 msch.any-owner-config.single-concurrency */
const SINGLE_CONCURRENCY = 1;

const isAnyOwnerKey = (key: unknown): boolean =>
  Predicate.isReadonlyObject(key) &&
  ((key["type"] === "Identifier" && key["name"] === ANY_OWNER_KEY) ||
    (key["type"] === "Literal" && key["value"] === ANY_OWNER_KEY));

const isTrueLiteral = (value: unknown): boolean =>
  Predicate.isReadonlyObject(value) && value["type"] === "Literal" && value["value"] === true;

const hasAnyOwnerTrue = (node: unknown): boolean => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.some(hasAnyOwnerTrue));
  }
  if (!Predicate.isReadonlyObject(node)) {
    return false;
  }
  if (node["type"] === "Property" && isAnyOwnerKey(node["key"]) && isTrueLiteral(node["value"])) {
    return true;
  }
  return pipe(Rec.values(node), Arr.some(hasAnyOwnerTrue));
};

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
      return Option.liftPredicate(files.dirname(file), () => hasAnyOwnerTrue(parsed.program));
    }),
    { concurrency: SINGLE_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
