import { Array as Arr, Option, Predicate, pipe } from "effect";
import type { TestProjectInlineConfiguration, UserConfig } from "vite-plus";

type TestProject = NonNullable<NonNullable<UserConfig["test"]>["projects"]>[number];

const isInline = (project: TestProject): project is TestProjectInlineConfiguration =>
  Predicate.isObject(project);

const inGroup = (project: TestProject, groupOrder: number): TestProject => {
  if (!isInline(project)) {
    return project;
  }
  const { test = {} } = project;
  return { ...project, test: { ...test, sequence: { ...test.sequence, groupOrder } } };
};

/** @internal */
export const projectsOf = ({ test }: UserConfig): readonly TestProject[] =>
  pipe(
    Option.fromUndefinedOr(test),
    Option.flatMap(({ projects }) => Option.fromUndefinedOr(projects)),
    Option.getOrElse((): readonly TestProject[] => []),
  );

/** @internal */
export const withGroups = (config: UserConfig): UserConfig => ({
  ...config,
  test: { ...config.test, projects: pipe(projectsOf(config), Arr.map(inGroup)) },
});
