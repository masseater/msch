import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { RUN_TASKS } from "@r_masseater/msch-vocabulary";
import {
  configObjectsIn,
  decodeLocatedProperty,
  decodeObjectExpression,
  propertyValue,
  unwrapped,
  workspaceConfigOf,
  workspaceProjects,
} from "@r_masseater/msch-workspace/workspace";
import { decodePackageJson } from "@r_masseater/pnpm-files/npm";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import type { WaitedTask } from "./waited-tasks.ts";

type Manifest = Option.Option.Value<ReturnType<typeof decodePackageJson>>;

type Config = Effect.Success<ReturnType<typeof workspaceConfigOf>>;

/** @hime5 msch.task-owners.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.task-owners.workspace-protocol */
const WORKSPACE_PROTOCOL = "workspace:";

const isLinked = Str.startsWith(WORKSPACE_PROTOCOL);

/** @hime5 msch.task-owners.task-owner */
export interface TaskOwner {
  readonly directory: string;
  readonly manifest: Manifest;
  readonly config: Config;
}

const taskOwner = Effect.fn(function* taskOwner(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const config = yield* workspaceConfigOf(root, directory);
  const source = yield* files.readFile(files.join(root, directory, PACKAGE_JSON_FILE));
  return pipe(
    source,
    Option.flatMap(decodePackageJson),
    Option.map((manifest): TaskOwner => ({ directory, manifest, config })),
  );
});

/** @internal */
export const taskOwners = Effect.fn(function* taskOwners(root: string) {
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(projects, ({ directory }) => taskOwner(root, directory), {
    concurrency: READ_CONCURRENCY,
  });
  return Arr.getSomes(found);
});

const lacksKeys =
  (keys: readonly string[]) =>
  (node: unknown): boolean =>
    Arr.matchLeft(keys, {
      onEmpty: () => false,
      onNonEmpty: (key, rest) =>
        pipe(
          decodeObjectExpression(unwrapped(node)),
          Option.filter(({ properties }) =>
            pipe(
              properties,
              Arr.every((property) => Option.isSome(decodeLocatedProperty(property))),
            ),
          ),
          Option.exists(() =>
            pipe(propertyValue(key)(node), Option.toArray, Arr.every(lacksKeys(rest))),
          ),
        ),
    });

const configLacks = (config: Config, task: string): boolean => {
  const [run, tasks] = RUN_TASKS;
  return pipe(
    Option.toArray(config),
    Arr.map(({ program }) => configObjectsIn(program)),
    Arr.every(
      (objects) =>
        Arr.isReadonlyArrayNonEmpty(objects) &&
        pipe(
          objects,
          Arr.every(
            ({ settings, isWhole }) =>
              isWhole &&
              pipe(
                settings,
                Arr.filter(({ name }) => name === run),
                Arr.every(({ value }) => lacksKeys([tasks, task])(value)),
              ),
          ),
        ),
    ),
  );
};

const lacksTask =
  (task: string) =>
  ({ manifest, config }: TaskOwner): boolean =>
    !Rec.has(manifest.scripts ?? {}, task) && configLacks(config, task);

/** @internal */
export const waitsForNothing =
  (owners: readonly TaskOwner[]) =>
  (manifest: Manifest) =>
  ({ task, sections }: WaitedTask): boolean =>
    pipe(
      sections,
      Arr.flatMap((section) => Rec.toEntries(manifest[section] ?? {})),
      Arr.filter(([, specifier]) => isLinked(specifier)),
      Arr.every(([name]) =>
        pipe(
          owners,
          Arr.findFirst((owner) => owner.manifest.name === name),
          Option.exists(lacksTask(task)),
        ),
      ),
    );
