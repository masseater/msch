import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";
import { parse } from "vite-plus";

import { workspaceConfigs } from "#/package/index.ts";

/**
 * @hime5 msch.any-owner-config.config-file
 * @internal
 */
export const CONFIG_FILE = "vite.config.ts";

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
export const anyOwnerDirectories = Effect.fn("anyOwnerDirectories")(function* anyOwnerDirectories(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const names = yield* workspaceConfigs(root);
  const found = yield* Effect.forEach(
    names,
    Effect.fn("checkAnyOwnerConfig")(function* checkAnyOwnerConfig(name: string) {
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
