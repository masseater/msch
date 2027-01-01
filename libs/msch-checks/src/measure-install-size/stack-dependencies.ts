import { STACK_CATALOG } from "@r_masseater/msch-vocabulary";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.stack-dependencies.install-size-rule */
const INSTALL_SIZE: RuleName = "install-size";

/** @hime5 msch.stack-dependencies.stack-dependency-rule */
const STACK_DEPENDENCY: RuleName = "stack-dependency";

/** @hime5 msch.stack-dependencies.budget-key */
const BUDGET_KEY = "installSize";

/** @hime5 msch.stack-dependencies.dependencies-key */
const DEPENDENCIES_KEY = '"dependencies"';

/** @hime5 msch.stack-dependencies.start */
const START = 0;

/** @hime5 msch.install-size.megabyte */
const MEGABYTE = 1_000_000;

/** @hime5 msch.install-size.megabyte-digits */
const MEGABYTE_DIGITS = 1;

/** @internal */
export const megabytes = (bytes: number): string =>
  `${(bytes / MEGABYTE).toFixed(MEGABYTE_DIGITS)} MB`;

/** @internal */
export const stackProblems = (
  file: string,
  source: string,
  dependencies: Readonly<Record<string, string>>,
): readonly Problem[] => {
  const section = Option.getOrElse(Str.indexOf(DEPENDENCIES_KEY)(source), () => START);
  const rest = Str.slice(section)(source);
  return pipe(
    Rec.toEntries(dependencies),
    Arr.filter(([, specifier]) => specifier === STACK_CATALOG),
    Arr.map(([name]): Problem => {
      const { line, column } = positionOf(source)(
        section + Option.getOrElse(Str.indexOf(`"${name}"`)(rest), () => START),
      );
      return {
        file,
        line,
        column,
        rule: STACK_DEPENDENCY,
        message: `${name} comes from the stack catalog, so every project that installs this package already has it. Move it to peerDependencies and keep it in devDependencies, so the installing project shares one copy.`,
      };
    }),
  );
};

/** @internal */
export const budgetProblemAt = Effect.fn(function* budgetProblemAt({
  configFile,
  rule = INSTALL_SIZE,
  message,
}: {
  readonly configFile: string;
  readonly rule?: RuleName;
  readonly message: string;
}) {
  const files = yield* RepositoryFiles;
  const config = yield* files.readFile(configFile);
  const source = Option.getOrElse(config, () => "");
  const index = Option.getOrElse(Str.indexOf(BUDGET_KEY)(source), () => START);
  const { line, column } = positionOf(source)(index);
  return { file: configFile, line, column, rule, message } satisfies Problem;
});
