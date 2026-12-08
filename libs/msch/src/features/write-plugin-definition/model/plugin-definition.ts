import { pathToFileURL } from "node:url";

import { moduleFiles, pluginNameOf } from "@r_masseater/agent-effect-plugins";
import type { PluginFile } from "@r_masseater/agent-effect-plugins";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Result } from "effect";

import { workspaceProjects } from "#/shared/workspace/index.ts";
import type { WorkspaceProject } from "#/shared/workspace/index.ts";

/**
 * Rule name of findings about generated plugin files that were out of date or could not be
 * generated.
 * @hime5 msch.plugin-definition.rule
 */
const RULE: RuleName = "plugin-definition";

/**
 * File name of the TypeScript module a workspace defines its Claude Code plugin in.
 * @hime5 msch.plugin-definition.definition
 */
const DEFINITION = "plugin.ts";

/**
 * How many workspaces have their plugin files generated at once.
 * @hime5 msch.plugin-definition.concurrency
 */
const CONCURRENCY = 4;

/** Makes a whole-file finding under the plugin definition rule. */
const problem = problemInFile(RULE);

/** Turns a thrown value into readable text for a finding. */
const reasonOf = (failure: unknown): string => {
  if (failure instanceof Error) {
    return failure.message;
  }
  return String(failure);
};

/** Imports the plugin definition module, failing with the reason it could not be loaded. */
const load = (file: string): Effect.Effect<unknown, string> =>
  Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(file).href),
    catch: reasonOf,
  });

/**
 * Writes one generated plugin file when its content differs and reports that it must be committed.
 */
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

/**
 * Generates the plugin files of a workspace from its definition module, its package name and
 * description.
 */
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
      name: pluginNameOf(name),
      ...Option.match(project.description, {
        onNone: () => ({}),
        onSome: (description) => ({ description }),
      }),
    }).pipe(Effect.mapError(reasonOf));
  });

/**
 * Regenerates the plugin files of a workspace that has a definition module, or reports why it could
 * not load.
 */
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

/**
 * Regenerates the plugin files of every workspace from its definition module and reports the files
 * that changed or failed.
 * @internal
 */
export const writePluginDefinitions = Effect.fn("writePluginDefinitions")(
  function* writePluginDefinitions(root: string) {
    const projects = yield* workspaceProjects(root);
    const found = yield* Effect.forEach(projects, (project) => writeOne(root, project), {
      concurrency: CONCURRENCY,
    });
    return Arr.flatten(found);
  },
);
