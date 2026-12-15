import { fileURLToPath } from "node:url";

import { PACKAGE_JSON_FILE } from "@r_masseater/node-repo/kestrion";
import { plainText } from "@r_masseater/node-repo/process";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { findSkillFiles } from "@tanstack/intent";
import { Array as Arr, Effect, Option, Record as Rec, Schema, String as Str, pipe } from "effect";
import { ChildProcess } from "effect/process";

import { publishedProjects, workspaceManifest } from "#/workspace/index.ts";
import type { WorkspaceProject } from "#/workspace/index.ts";

/** @hime5 msch.published-skills.rule */
const RULE: RuleName = "published-skills";

/** @hime5 msch.published-skills.intent-keyword */
const KEYWORD = "tanstack-intent";

/** @hime5 msch.published-skills.skills-directory */
const SKILLS = "skills";

/** @hime5 msch.published-skills.skill-file */
const SKILL_FILE = "SKILL.md";

/** @hime5 msch.published-skills.task-file */
const TASK_FILE = "task.md";

/** @hime5 msch.published-skills.tasks-directory */
const TASKS = "tests/skills";

/** @hime5 msch.published-skills.succeeded */
const SUCCEEDED = 0;

/** @hime5 msch.published-skills.intent-cli */
const INTENT_CLI = fileURLToPath(new URL("./cli.mjs", import.meta.resolve("@tanstack/intent")));

const problemAt = problemInFile(RULE);

const skillDirectoriesIn = (
  files: typeof RepositoryFiles.Service,
  directory: string,
): readonly string[] =>
  pipe(
    findSkillFiles(files.join(directory, SKILLS)),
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

const approvedIn = Effect.fn("approvedIn")(function* approvedIn(root: string) {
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

const taskFilesIn = Effect.fn("taskFilesIn")(function* taskFilesIn(
  root: string,
  project: WorkspaceProject,
) {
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

const validationOf = Effect.fn("validationOf")(function* validationOf(directory: string) {
  const handle = yield* ChildProcess.make("node", [INTENT_CLI, "validate", SKILLS], {
    cwd: directory,
    extendEnv: true,
    stdin: "ignore",
  });
  const [output, status] = yield* Effect.all([plainText(handle.all), handle.exitCode], {
    concurrency: "unbounded",
  });
  return Option.liftPredicate(Str.trim(output), () => Number(status) !== SUCCEEDED);
}, Effect.scoped);

const problemsIn = Effect.fn("problemsIn")(function* problemsIn(
  root: string,
  approved: ReadonlySet<string>,
  project: WorkspaceProject,
) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const manifest = files.join(directory, PACKAGE_JSON_FILE);
  const skills = skillDirectoriesIn(files, directory);
  if (!Arr.isReadonlyArrayNonEmpty(skills)) {
    return [
      problemAt(
        manifest,
        `is published without agent skills. Write the tasks an agent needs for this package as ${SKILLS}/<task>/${SKILL_FILE}, so that repositories which approve them in the permissions of pnpm-workspace.yaml give their agents guidance for the installed version.`,
      ),
    ];
  }
  const taskFiles = yield* taskFilesIn(root, project);
  const validation = yield* validationOf(directory).pipe(
    Effect.orElseSucceed(() => Option.none<string>()),
  );
  return [
    ...pipe(
      [...packagingMessages(project, skills, approved), ...taskMessages(files, skills, taskFiles)],
      Arr.map((message) => problemAt(manifest, message)),
    ),
    ...pipe(
      validation,
      Option.map((output) =>
        problemAt(files.join(directory, SKILLS), `fails intent validate:\n${output}`),
      ),
      Option.toArray,
    ),
  ];
});

/** @internal */
export const checkPublishedSkills = Effect.fn("checkPublishedSkills")(
  function* checkPublishedSkills(root: string) {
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
  },
);
