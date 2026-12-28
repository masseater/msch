import { fileURLToPath } from "node:url";

import { PACKAGE_JSON_FILE, SKILL_FILE } from "@r_masseater/glossary";
import type { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { publishedProjects, workspaceManifest } from "@r_masseater/msch-workspace/workspace";
import { run } from "@r_masseater/node-repo/process";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { findSkillFiles } from "@tanstack/intent";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { skillFileLinkProblems } from "./published-skill-links.ts";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.published-skills.rule */
const RULE: RuleName = "published-skills";

/** @hime5 msch.published-skills.intent-keyword */
const KEYWORD = "tanstack-intent";

/** @hime5 msch.published-skills.skills-directory */
const SKILLS = "skills";

/** @hime5 msch.published-skills.task-file */
const TASK_FILE = "task.md";

/** @hime5 msch.published-skills.tasks-directory */
const TASKS = "tests/skills";

/** @hime5 msch.published-skills.intent-cli */
const INTENT_CLI = fileURLToPath(new URL("./cli.mjs", import.meta.resolve("@tanstack/intent")));

const problemAt = problemInFile(RULE);

const skillDirectoriesIn = (
  files: typeof RepositoryFiles.Service,
  listed: readonly string[],
  directory: string,
): readonly string[] =>
  pipe(
    listed,
    Arr.filter((file) => files.basename(file) === SKILL_FILE),
    Arr.map((file) => files.relative(directory, files.dirname(file))),
  );

const isShipped =
  (listed: readonly string[]) =>
  (skill: string): boolean =>
    Arr.contains(listed, SKILLS) || Arr.contains(listed, skill);

/** @hime5 msch.published-skills.permissions */
const Permissions = Schema.Struct({
  permissions: Schema.Record(Schema.String, Schema.Unknown),
});

const approvedIn = Effect.fn(function* approvedIn(root: string) {
  const manifest = yield* workspaceManifest(root);
  return pipe(
    manifest,
    Option.flatMap(Schema.decodeUnknownOption(Permissions)),
    Option.map(({ permissions }) => new Set(Rec.keys(permissions))),
    Option.getOrElse((): ReadonlySet<string> => new Set()),
  );
});

const packagingMessages = (
  { keywords, files, packageName }: WorkspaceProject,
  skills: readonly string[],
  approved: ReadonlySet<string>,
): readonly string[] => {
  const keyword = pipe(
    Option.liftPredicate(keywords, (own) => !Arr.contains(own, KEYWORD)),
    Option.map(
      () =>
        `is published with skills but lacks the ${KEYWORD} keyword, so Intent does not find them. Add it to keywords.`,
    ),
  );
  const unshipped = pipe(
    files,
    Option.map((listed) =>
      pipe(
        skills,
        Arr.filter((skill) => !isShipped(listed)(skill)),
      ),
    ),
    Option.filter((left) => Arr.isReadonlyArrayNonEmpty(left)),
    Option.map(
      (left) =>
        `leaves ${Arr.join(left, ", ")} out of files, so the published package does not ship them. List them in files.`,
    ),
  );
  const unapproved = pipe(
    packageName,
    Option.filter((name) => !approved.has(name)),
    Option.map(
      (name) =>
        `is published with skills but is not in the permissions of pnpm-workspace.yaml, so vp install leaves them awaiting approval. Add "${name}": { skills: true } there.`,
    ),
  );
  return Arr.getSomes([keyword, unshipped, unapproved]);
};

const taskFilesIn = Effect.fn(function* taskFilesIn(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const tracked = yield* files.trackedFiles(root, [project.directory]);
  return pipe(
    tracked,
    Arr.filter((file) => files.basename(file) === TASK_FILE),
    Arr.map((file) => files.relative(directory, files.join(root, file))),
  );
});

const belongsTo =
  (task: string) =>
  (skill: string): boolean =>
    task === skill || Str.startsWith(`${skill}-`)(task);

const taskMessages = (
  files: typeof RepositoryFiles.Service,
  skills: readonly string[],
  taskFiles: readonly string[],
): readonly string[] => {
  const placed = pipe(
    taskFiles,
    Arr.filter((file) => files.dirname(files.dirname(file)) === TASKS),
  );
  const misplaced = pipe(
    taskFiles,
    Arr.filter((file) => !pipe(placed, Arr.contains(file))),
    Arr.map(
      (file) =>
        `keeps the skill task ${file} outside ${TASKS}/<task>/${TASK_FILE}. Move it there with the files it hands to the agent.`,
    ),
  );
  const tasks = pipe(
    placed,
    Arr.map((file) => files.basename(files.dirname(file))),
  );
  const names = pipe(
    skills,
    Arr.map((skill) => files.basename(skill)),
  );
  const untested = pipe(
    names,
    Arr.filter(
      (skill) =>
        !pipe(
          tasks,
          Arr.some((task) => belongsTo(task)(skill)),
        ),
    ),
    Arr.map(
      (skill) =>
        `has no task for the skill ${skill}. Write ${TASKS}/${skill}/${TASK_FILE} with a grader that runs the expected solution and rejects the mistake the skill warns about.`,
    ),
  );
  const orphaned = pipe(
    tasks,
    Arr.filter((task) => !pipe(names, Arr.some(belongsTo(task)))),
    Arr.map(
      (task) =>
        `has the task ${TASKS}/${task} that names no skill. Name it after the skill it exercises, as <skill> or <skill>-<case>.`,
    ),
  );
  return [...misplaced, ...untested, ...orphaned];
};

const validationOf = (
  directory: string,
): Effect.Effect<Option.Option<string>, never, ChildProcessSpawner.ChildProcessSpawner> =>
  run("node", [INTENT_CLI, "validate", SKILLS], { cwd: directory }).pipe(
    Effect.match({
      onFailure: ({ message }) => Option.some(message),
      onSuccess: () => Option.none(),
    }),
  );

const skillValidationProblem = Effect.fn(function* skillValidationProblem(directory: string) {
  const files = yield* RepositoryFiles;
  const validation = yield* validationOf(directory).pipe(
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  return pipe(
    validation,
    Option.map((output) =>
      problemAt(files.join(directory, SKILLS), `fails intent validate:\n${output}`),
    ),
    Option.toArray,
  );
});

/** @hime5 msch.published-skills.check-input */
interface SkillCheckInput {
  readonly root: string;
  readonly approved: ReadonlySet<string>;
  readonly project: WorkspaceProject;
  readonly listedSkillFiles: readonly string[];
  readonly skills: readonly string[];
}

const collectSkillProblems = Effect.fn(function* collectSkillProblems({
  root,
  approved,
  project,
  listedSkillFiles,
  skills,
}: SkillCheckInput) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const manifest = files.join(directory, PACKAGE_JSON_FILE);
  const taskFiles = yield* taskFilesIn(root, project);
  const linkProblems = yield* skillFileLinkProblems(project, directory, listedSkillFiles);
  const validationProblems = yield* skillValidationProblem(directory);
  return [
    ...pipe(
      [...packagingMessages(project, skills, approved), ...taskMessages(files, skills, taskFiles)],
      Arr.map((message) => problemAt(manifest, message)),
    ),
    ...linkProblems,
    ...validationProblems,
  ];
});

const problemsIn = Effect.fn(function* problemsIn(
  root: string,
  approved: ReadonlySet<string>,
  project: WorkspaceProject,
) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const manifest = files.join(directory, PACKAGE_JSON_FILE);
  const listedSkillFiles = findSkillFiles(files.join(directory, SKILLS));
  const skills = skillDirectoriesIn(files, listedSkillFiles, directory);
  if (!Arr.isReadonlyArrayNonEmpty(skills)) {
    return [
      problemAt(
        manifest,
        `is published without agent skills. Write the tasks an agent needs for this package as ${SKILLS}/<task>/${SKILL_FILE}, so that repositories which approve them in the permissions of pnpm-workspace.yaml give their agents guidance for the installed version.`,
      ),
    ];
  }
  return yield* collectSkillProblems({ root, approved, project, listedSkillFiles, skills });
});

/** @internal */
export const checkPublishedSkills = Effect.fn(function* checkPublishedSkills(root: string) {
  const projects = yield* publishedProjects(root);
  const approved = yield* approvedIn(root);
  const problems = yield* Effect.forEach(
    projects,
    (project) => problemsIn(root, approved, project),
    {
      concurrency: 1,
    },
  );
  return Arr.flatten(problems);
});
