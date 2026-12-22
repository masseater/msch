import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { parse } from "vite-plus";

import { keyValues } from "./config-literal.ts";
import type { WorkspaceFallow } from "./workspace-fallow.ts";
import { prefixed } from "./workspace-patterns.ts";

/** @hime5 msch.type-aware-projects.tsconfig */
const TSCONFIG = "tsconfig.json";

/** @hime5 msch.type-aware-projects.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.type-aware-projects.ts-project */
type TsProject = Readonly<{ file: string; mapped: boolean }>;

const projectAt = Effect.fn(function* projectAt(root: string, file: string) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, file));
  if (Option.isNone(source)) {
    return Option.none<TsProject>();
  }
  const parsed = yield* Effect.promise(() =>
    parse(`${file}.ts`, `(${source.value})`, { lang: "ts" }),
  );
  const mappers = keyValues("contentMappers")(parsed.program);
  return Option.some<TsProject>({ file, mapped: Arr.isReadonlyArrayNonEmpty(mappers) });
});

export const typeAwareProjects = Effect.fn(function* typeAwareProjects(
  root: string,
  directories: readonly string[],
) {
  const candidates = [
    TSCONFIG,
    ...pipe(
      directories,
      Arr.map((directory) => prefixed(directory)(TSCONFIG)),
    ),
  ];
  const found = yield* Effect.forEach(candidates, (file) => projectAt(root, file), {
    concurrency: READ_CONCURRENCY,
  });
  const projects = Arr.getSomes(found);
  if (
    !pipe(
      projects,
      Arr.some(({ mapped }) => mapped),
    )
  ) {
    return [];
  }
  const analyzed = pipe(
    projects,
    Arr.filter(({ mapped }) => !mapped),
    Arr.map(({ file }) => file),
  );
  return [{ typeAware: { projects: analyzed } }] satisfies readonly WorkspaceFallow[];
});
