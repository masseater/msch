import { refusalsOf } from "@r_masseater/msch-oxlint/dead-code";
import { TASK_NAMES } from "@r_masseater/msch-vocabulary";
import { listOf, sectionOf } from "@r_masseater/msch-workspace/merge-value";
import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";

type Section = ReturnType<typeof sectionOf>;

/** @hime5 msch.refusals.severity-only */
const SEVERITY_ONLY = 1;

/** @internal */
export const fallowRefusals = (own: readonly Section[]): readonly string[] =>
  pipe(
    own,
    Arr.flatMap(refusalsOf),
    Arr.map(
      ({ path, fix }) =>
        `fallow.${path} changes what fallow checks. Nothing in a repository leaves code out of that check. ${fix}`,
    ),
  );

const pluginOf = (rule: string): string => Arr.headNonEmpty(Str.split(rule, "/"));

const namedPlugins = (section: Section): readonly string[] =>
  pipe(listOf(section["plugins"]), Arr.filter(Predicate.isString));

const rulesOf = (section: Section): readonly (readonly [string, unknown])[] =>
  pipe(
    [section, ...pipe(listOf(section["overrides"]), Arr.map(sectionOf))],
    Arr.flatMap(({ rules }) => Rec.toEntries(sectionOf(rules))),
  );

/** @internal */
export const lintRefusals = ({ lint }: UserConfig, own: readonly Section[]): readonly string[] => {
  const shared = Arr.difference(
    namedPlugins(sectionOf(lint)),
    pipe(own, Arr.flatMap(namedPlugins)),
  );
  return pipe(
    own,
    Arr.flatMap(rulesOf),
    Arr.filter(
      ([rule, value]) =>
        listOf(value).length > SEVERITY_ONLY && Arr.contains(shared, pluginOf(rule)),
    ),
    Arr.map(
      ([rule]) =>
        `The lint configuration changes the options of ${rule}, which msch already turns on with its category. Options of preset rules are not changed: fix what the rule reports, or change the rule in msch.`,
    ),
  );
};

/** @hime5 msch.refusals.dependency-plugin */
const DEPENDENCY_PLUGIN = "dependencies";

/** @internal */
export const treelintRefusals = (
  own: readonly Section[],
  manifests: readonly string[],
): readonly string[] => {
  const changed = pipe(
    own,
    Arr.flatMap(rulesOf),
    Arr.map(([rule]) => rule),
    Arr.filter((rule) => pluginOf(rule) === DEPENDENCY_PLUGIN),
  );
  const ignored = pipe(
    own,
    Arr.flatMap(({ ignores }) => listOf(ignores)),
    Arr.filter(Predicate.isString),
    Arr.filter((glob) => pipe(manifests, Arr.some(matcher([glob])))),
  );
  return [
    ...pipe(
      changed,
      Arr.map(
        (rule) =>
          `treelint changes ${rule}. Nothing in a repository changes which packages it may depend on: remove the package that the rule names, or change the rule in msch.`,
      ),
    ),
    ...pipe(
      ignored,
      Arr.map(
        (glob) =>
          `treelint ignores ${glob}, which leaves a package.json out of the dependency rules. Remove it.`,
      ),
    ),
  ];
};

/** @internal */
export const runRefusals = ({ run = {} }: UserConfig): readonly string[] =>
  pipe(
    Option.fromUndefinedOr(run.tasks),
    Option.flatMap((tasks) => Option.fromUndefinedOr(tasks[TASK_NAMES.verify])),
    Option.toArray,
    Arr.flatMap((task) => listOf(sectionOf(task)["dependsOn"])),
    Arr.filter((needed) => needed === TASK_NAMES.test),
    Arr.map(
      () =>
        "verify runs the test task. Tests run in CI through the ci task, so verify, which the pre-push hook runs, leaves them out.",
    ),
  );
