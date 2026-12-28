import { fileURLToPath } from "node:url";

import { MARKDOWN_EXTENSION, PACKAGE_JSON_FILE, SKILL_FILE } from "@r_masseater/glossary";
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

/** @hime5 msch.published-skills.evals-directory */
const EVALS = "evals";

/** @hime5 msch.published-skills.prompt-file */
const PROMPT_FILE = "prompt.md";

/** @hime5 msch.published-skills.graders-directory */
const GRADERS = "graders";

/** @hime5 msch.published-skills.separate-tasks */
const SEPARATE_TASKS = "tests/skills";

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

const trackedIn = Effect.fn(function* trackedIn(root: string, project: WorkspaceProject) {
  const files = yield* RepositoryFiles;
  const directory = files.join(root, project.directory);
  const tracked = yield* files.trackedFiles(root, [project.directory]);
  return pipe(
    tracked,
    Arr.map((file) => files.relative(directory, files.join(root, file))),
  );
});

const evalMessagesOf =
  (files: typeof RepositoryFiles.Service, tracked: readonly string[]) =>
  (skill: string): readonly string[] => {
    const evals = `${skill}/${EVALS}`;
    const cases = pipe(
      tracked,
      Arr.filter((file) => files.basename(file) === PROMPT_FILE),
      Arr.map((file) => files.dirname(file)),
      Arr.filter((directory) => files.dirname(directory) === evals),
    );
    if (!Arr.isReadonlyArrayNonEmpty(cases)) {
      return [
        `has no eval for the skill ${files.basename(skill)}. Write the request of a developer as ${evals}/<case>/${PROMPT_FILE} and what a right answer does as ${evals}/<case>/${GRADERS}/<name>.md, and run the expected solution and the mistake the skill warns about in a test under src.`,
      ];
    }
    return pipe(
      cases,
      Arr.filter(
        (directory) =>
          !pipe(
            tracked,
            Arr.some(
              (file) =>
                files.dirname(file) === `${directory}/${GRADERS}` &&
                Str.endsWith(MARKDOWN_EXTENSION)(file),
            ),
          ),
      ),
      Arr.map(
        (directory) =>
          `has the eval ${directory} without a grader. Write what a right answer does as ${directory}/${GRADERS}/<name>.md.`,
      ),
    );
  };

const taskMessages = (
  files: typeof RepositoryFiles.Service,
  skills: readonly string[],
  tracked: readonly string[],
): readonly string[] => {
  const separate = pipe(
    Option.liftPredicate(SEPARATE_TASKS, (directory) =>
      pipe(tracked, Arr.some(Str.startsWith(`${directory}/`))),
    ),
    Option.map(
      (directory) =>
        `keeps the tasks of its skills in ${directory}, away from the skills. Move each to ${SKILLS}/<skill>/${EVALS}/<case>/ with the files it hands to the agent.`,
    ),
    Option.toArray,
  );
  return [...separate, ...pipe(skills, Arr.flatMap(evalMessagesOf(files, tracked)))];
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
  const tracked = yield* trackedIn(root, project);
  const linkProblems = yield* skillFileLinkProblems(project, directory, listedSkillFiles);
  const validationProblems = yield* skillValidationProblem(directory);
  return [
    ...pipe(
      [...packagingMessages(project, skills, approved), ...taskMessages(files, skills, tracked)],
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
