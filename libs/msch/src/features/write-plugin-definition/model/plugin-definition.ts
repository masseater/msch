import { pathToFileURL } from "node:url";

import { moduleFiles } from "@r_masseater/cc-effect-hooks";
import type { PluginFile } from "@r_masseater/cc-effect-hooks";
import { Array as Arr, Effect, Option, Result, String as Str, pipe } from "effect";

import { workspaceProjects } from "#/entities/workspace/index.ts";
import type { WorkspaceProject } from "#/entities/workspace/index.ts";
import { problemInFile } from "#/shared/lib/problem.ts";
import type { Problem, RuleName } from "#/shared/lib/problem.ts";
import { RepositoryFiles } from "#/shared/lib/repository-files.ts";

const RULE: RuleName = "plugin-definition";
const DEFINITION = "plugin.ts";
const CONCURRENCY = 4;

const problem = problemInFile(RULE);

const reasonOf = (failure: unknown): string => {
  if (failure instanceof Error) {
    return failure.message;
  }
  return String(failure);
};

const load = (file: string): Effect.Effect<unknown, string> =>
  Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(file).href),
    catch: reasonOf,
  });

const rewrite = Effect.fn("rewrite")(function* rewrite(
  directory: string,
  { path, text }: PluginFile,
) {
  const files = yield* RepositoryFiles;
  const file = files.join(directory, path);
  const written = yield* files.readFile(file);
  if (Option.exists(written, (found) => found === text)) {
    return Option.none<Problem>();
  }
  yield* files.writeFile(file, text);
  return Option.some(
    problem(file, `${path} is generated from ${DEFINITION}. msch rewrote it; commit the result.`),
  );
});

const pluginName = (packageName: string): string =>
  pipe(packageName, Str.replace(/^@[^/]+\//u, ""));

const filesOf = (
  project: WorkspaceProject,
  definition: string,
): Effect.Effect<readonly PluginFile[], string> =>
  Effect.gen(function* generate() {
    const name = yield* Effect.fromOption(project.packageName).pipe(
      Effect.mapError(() => `${project.directory}/package.json has no name for plugin.json.`),
    );
    const loaded = yield* load(definition);
    return yield* moduleFiles(loaded, {
      name: pluginName(name),
      ...Option.match(project.description, {
        onNone: () => ({}),
        onSome: (description) => ({ description }),
      }),
    }).pipe(Effect.mapError(reasonOf));
  });

const writeOne = Effect.fn("writeOne")(function* writeOne(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const definition = files.join(directory, DEFINITION);
  const present = yield* files.exists(definition);
  if (!present) {
    return [];
  }
  const generated = yield* Effect.result(filesOf(project, definition));
  return yield* Result.match(generated, {
    onFailure: (reason) =>
      Effect.succeed([problem(definition, `msch could not load the plugin definition: ${reason}`)]),
    onSuccess: (written) =>
      Effect.forEach(written, (file) => rewrite(directory, file), { concurrency: 1 }).pipe(
        Effect.map(Arr.getSomes),
      ),
  });
});

/** @internal */
export const writePluginDefinitions = Effect.fn("writePluginDefinitions")(
  function* writePluginDefinitions(root: string) {
    const projects = yield* workspaceProjects(root);
    const found = yield* Effect.forEach(projects, (project) => writeOne(root, project), {
      concurrency: CONCURRENCY,
    });
    return Arr.flatten(found);
  },
);
