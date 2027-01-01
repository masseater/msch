import { TSCONFIG_FILE } from "@r_masseater/glossary";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { decodeTsconfig, inheritedFrom } from "./tsconfig-extends.ts";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.shared-tsconfig.rule */
const RULE: RuleName = "shared-tsconfig";

/** @hime5 msch.shared-tsconfig.base */
const BASE = `${SELF_NAME}/tsconfig`;

/** @hime5 msch.shared-tsconfig.message */
const MESSAGE = `The extends of this file do not lead to ${BASE}, which holds the compiler options every repository that uses msch shares, so the options written here stay behind when msch changes them. Write "extends": "${BASE}" and keep only what differs from it, such as jsx, plugins and include.`;

/** @internal */
export const checkSharedTsconfig = Effect.fn(function* checkSharedTsconfig(root: string) {
  const files = yield* RepositoryFiles;
  const path = files.join(root, TSCONFIG_FILE);
  const text = yield* files.readFile(path);
  const config = pipe(text, Option.flatMap(decodeTsconfig));
  const names = yield* Option.match(config, {
    onNone: () => Effect.succeed<readonly string[]>([]),
    onSome: (found) => inheritedFrom(path, found).pipe(Effect.map((inherited) => inherited.names)),
  });
  return Arr.filter([problemInFile(RULE)(path, MESSAGE)], () => !Arr.contains(names, BASE));
});
