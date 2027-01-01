import { SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { hasExtension, includesAny, segments } from "@r_masseater/quinvaro";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { packageNameOf } from "#/package-name/index.ts";
import { parseScript } from "#/parse-script/index.ts";

import type { DeclaringWorkspace, UsedDependencies } from "./declared-dependencies.ts";
import { textsIn } from "./launched-programs.ts";

/** @hime5 msch.upstream-dependencies.upstream-directory */
const UPSTREAM = "upstream";

/** @hime5 msch.upstream-dependencies.read-concurrency */
const READ_CONCURRENCY = 16;

const isScript = hasExtension(SCRIPT_EXTENSIONS);

const isUpstreamScript = (file: string): boolean =>
  isScript(file) && Arr.contains(segments(file), UPSTREAM);

const upstreamIn = Effect.fn(function* upstreamIn(
  root: string,
  file: string,
  { directory, declared }: DeclaringWorkspace,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, file));
  const naming = pipe(text, Option.filter(includesAny(declared)));
  if (Option.isNone(naming)) {
    return Option.none<UsedDependencies>();
  }
  const parsed = yield* parseScript(file, naming.value).pipe(Effect.orDie);
  const named = pipe(textsIn(parsed.program), Arr.map(packageNameOf));
  return Option.some<UsedDependencies>({ directory, names: Arr.intersection(declared, named) });
});

/** @internal */
export const upstreamDependencies = Effect.fn(function* upstreamDependencies(
  root: string,
  ownerOf: (file: string) => DeclaringWorkspace,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(listed, Arr.filter(isUpstreamScript)),
    (file) => upstreamIn(root, file, ownerOf(file)),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
