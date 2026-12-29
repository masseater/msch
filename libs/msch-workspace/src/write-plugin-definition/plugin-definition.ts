import { pathToFileURL } from "node:url";

import { moduleFiles, pluginNameOf } from "@r_masseater/agent-effect-plugins";
import type { staleFiles } from "@r_masseater/agent-effect-plugins";
import { PLUGIN_DEFINITION_FILE } from "@r_masseater/msch-vocabulary";
import { reasonOf } from "@r_masseater/quinvaro";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Result, pipe } from "effect";

import { workspaceProjects } from "#/workspace/index.ts";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type PluginFile = Parameters<typeof staleFiles>[0][number];
type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.plugin-definition.rule */
const RULE: RuleName = "plugin-definition";

/** @hime5 msch.plugin-definition.concurrency */
const CONCURRENCY = 4;

/** @hime5 msch.plugin-definition.antigravity-manifest */
const ANTIGRAVITY_MANIFEST = ".antigravity-plugin/plugin.json";

const problem = problemInFile(RULE);

const load = (file: string): Effect.Effect<unknown, string> =>
  Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(file).href),
    catch: reasonOf,
  });

const rewrite = Effect.fn(function* rewrite(directory: string, { path, text }: PluginFile) {
  const files = yield* RepositoryFiles;
  const file = files.join(directory, path);
  const written = yield* files.readFile(file);
  if (Option.exists(written, (found) => found === text)) {
    return Option.none<Problem>();
  }
  yield* files.writeFile(file, text);
  return Option.some(
    problem(
      file,
      `${path} is generated from ${PLUGIN_DEFINITION_FILE}. msch rewrote it; commit the result.`,
    ),
  );
});

const leftover = Effect.fn(function* leftover(directory: string, written: readonly PluginFile[]) {
  const files = yield* RepositoryFiles;
  const file = files.join(directory, ANTIGRAVITY_MANIFEST);
  const present = yield* files.exists(file);
  const wanted = pipe(
    written,
    Arr.some(({ path }) => path === ANTIGRAVITY_MANIFEST),
  );
  return pipe(
    Option.liftPredicate(
      problem(
        file,
        `${PLUGIN_DEFINITION_FILE} no longer generates this file, and Antigravity ignores the root plugin.json and hooks.json while it exists. Delete it.`,
      ),
      () => present && !wanted,
    ),
    Option.toArray,
  );
});

const writeAll = Effect.fn(function* writeAll(directory: string, written: readonly PluginFile[]) {
  const rewritten = yield* Effect.forEach(written, (file) => rewrite(directory, file), {
    concurrency: 1,
  });
  const left = yield* leftover(directory, written);
  return [...Arr.getSomes(rewritten), ...left];
});

/** @internal */
export const loadPluginFiles = (
  directory: string,
  fields: Readonly<{
    name: string;
    description: Option.Option<string>;
    version: Option.Option<string>;
  }>,
): Effect.Effect<readonly PluginFile[], string, RepositoryFiles> =>
  Effect.gen(function* generate() {
    const files = yield* RepositoryFiles;
    const loaded = yield* load(files.join(directory, PLUGIN_DEFINITION_FILE));
    return yield* moduleFiles(loaded, {
      name: pluginNameOf(fields.name),
      ...Option.match(fields.description, {
        onNone: () => ({}),
        onSome: (description) => ({ description }),
      }),
      ...Option.match(fields.version, {
        onNone: () => ({}),
        onSome: (shipped) => ({ version: shipped }),
      }),
    }).pipe(Effect.mapError(reasonOf));
  });

const filesOf = (
  project: WorkspaceProject,
  directory: string,
): Effect.Effect<readonly PluginFile[], string, RepositoryFiles> =>
  Effect.gen(function* generate() {
    const name = yield* Effect.fromOption(project.packageName).pipe(
      Effect.mapError(() => `${project.directory}/package.json has no name for plugin.json.`),
    );
    const version = pipe(
      project.version,
      Option.filter(() => project.published),
    );
    return yield* loadPluginFiles(directory, {
      name,
      description: project.description,
      version,
    });
  });

const writeOne = Effect.fn(function* writeOne(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const definition = files.join(directory, PLUGIN_DEFINITION_FILE);
  const present = yield* files.exists(definition);
  if (!present) {
    return [];
  }
  const generated = yield* Effect.result(filesOf(project, directory));
  return yield* Result.match(generated, {
    onFailure: (reason) =>
      Effect.succeed([problem(definition, `msch could not load the plugin definition: ${reason}`)]),
    onSuccess: (written) => writeAll(directory, written),
  });
});

/** @internal */
export const writePluginDefinitions = Effect.fn(function* writePluginDefinitions(root: string) {
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(projects, (project) => writeOne(root, project), {
    concurrency: CONCURRENCY,
  });
  return Arr.flatten(found);
});
