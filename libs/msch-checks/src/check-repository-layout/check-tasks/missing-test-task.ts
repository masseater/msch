import { PACKAGE_JSON_FILE, VITE_CONFIG_FILE } from "@r_masseater/glossary";
import {
  definesTestTask,
  lacksTestTask,
  workspaceConfigOf,
  workspaceProjects,
} from "@r_masseater/msch-workspace/workspace";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, pipe } from "effect";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

/** @hime5 msch.missing-test-task.unversioned */
const UNVERSIONED = "0.0.0";

/** @hime5 msch.missing-test-task.read-concurrency */
const READ_CONCURRENCY = 8;

const problem = problemInFile("missing-test-task");

const isReleased = ({ published, version }: WorkspaceProject): boolean =>
  published && Option.exists(version, (found) => found !== UNVERSIONED);

const fileWithoutTest = Effect.fn(function* fileWithoutTest(root: string, directory: string) {
  const files = yield* RepositoryFiles;
  const config = yield* workspaceConfigOf(root, directory);
  if (Option.isNone(config)) {
    return Option.some(files.join(root, directory, PACKAGE_JSON_FILE));
  }
  const { file, program } = config.value;
  if (definesTestTask(program)) {
    return Option.none<string>();
  }
  const lacking = yield* lacksTestTask(file);
  return Option.liftPredicate(file, () => lacking);
});

const problemIn = Effect.fn(function* problemIn(root: string, directory: string) {
  const found = yield* fileWithoutTest(root, directory);
  return pipe(
    found,
    Option.map((file) =>
      problem(
        file,
        `${directory} is published, but it has no test task. The publish workflow runs \`vp run test\` in the package before it sends it to npm, so the release stops there. Write run.tasks.test in ${directory}/${VITE_CONFIG_FILE}, with the command \`vp test run\` and the cache lockedCache() of @r_masseater/msch/locked-inputs, and test what the package promises.`,
      ),
    ),
  );
});

/** @internal */
export const checkMissingTestTask = Effect.fn(function* checkMissingTestTask(root: string) {
  const projects = yield* workspaceProjects(root);
  const found = yield* Effect.forEach(
    pipe(projects, Arr.filter(isReleased)),
    ({ directory }) => problemIn(root, directory),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(found);
});
