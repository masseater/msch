import { TSCONFIG_FILE } from "@r_masseater/glossary";
import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { isTsconfig } from "./config-paths.ts";
import { basesOf, inheritedFrom, localBaseOf, readTsconfig } from "./tsconfig-extends.ts";

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.shared-tsconfig.rule */
const RULE: RuleName = "shared-tsconfig";

/** @hime5 msch.shared-tsconfig.base */
const BASE = `${SELF_NAME}/tsconfig`;

/** @hime5 msch.shared-tsconfig.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.shared-tsconfig.message */
const MESSAGE = `The extends of this file do not lead to ${BASE}, which holds the compiler options every repository that uses msch shares, so the options written here stay behind when msch changes them. Write "extends": "${BASE}" and keep only what differs from it, such as jsx, plugins and include.`;

const localBasesIn = Effect.fn(function* localBasesIn(path: string) {
  const config = yield* readTsconfig(path);
  const bases = pipe(Option.toArray(config), Arr.flatMap(basesOf));
  const local = yield* Effect.forEach(bases, (extended) => localBaseOf(path, extended), {
    concurrency: 1,
  });
  return Arr.getSomes(local);
});

const leadsToShared = Effect.fn(function* leadsToShared(path: string) {
  const config = yield* readTsconfig(path);
  const names = yield* Option.match(config, {
    onNone: () => Effect.succeed<readonly string[]>([]),
    onSome: (found) => inheritedFrom(path, found).pipe(Effect.map((inherited) => inherited.names)),
  });
  return Arr.contains(names, BASE);
});

/** @internal */
export const checkSharedTsconfig = Effect.fn(function* checkSharedTsconfig(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const configs = pipe(
    listed,
    Arr.filter(isTsconfig),
    Arr.map((file) => files.join(root, file)),
  );
  const extended = yield* Effect.forEach(configs, localBasesIn, { concurrency: READ_CONCURRENCY });
  const bases = pipe(
    Arr.flatten(extended),
    Arr.filter((path) => Arr.contains(configs, path)),
  );
  const unshared = yield* Effect.filter(
    Arr.dedupe([files.join(root, TSCONFIG_FILE), ...bases]),
    (path) => leadsToShared(path).pipe(Effect.map((leads) => !leads)),
    { concurrency: READ_CONCURRENCY },
  );
  return pipe(
    unshared,
    Arr.map((path) => problemInFile(RULE)(path, MESSAGE)),
  );
});
