import { launchesIn } from "@r_masseater/dravonel";
import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Section } from "./config-sections.ts";

export type GitHooksSection = NonNullable<UserConfig["gitHooks"]>;

type Launch = ReturnType<typeof launchesIn>[number];

/** @hime5 msch.git-hooks.reinstall-command */
const REINSTALL = "vp install";

/** @hime5 msch.git-hooks.verify-entry */
const VERIFY_ENTRY = "vp exec msch verify ";

/** @hime5 msch.git-hooks.pre-push-verify */
const PRE_PUSH_VERIFY = `${VERIFY_ENTRY}verify`;

/** @hime5 msch.config-weakenings.default-git-hooks */
export const GIT_HOOKS = {
  "pre-commit": ["vp staged", "vp exec msch --staged"],
  "commit-msg": ['vp exec msch --commit-msg "$1"'],
  "pre-push": ["vp exec msch --pre-push", PRE_PUSH_VERIFY],
  "post-checkout": [`[ "$3" = 0 ] || ${REINSTALL}`],
  "post-merge": [REINSTALL],
  "post-rewrite": [REINSTALL],
} as const satisfies GitHooksSection;

/** @hime5 msch.git-hooks.vp-program */
const VP_PROGRAM = "vp";

/** @hime5 msch.git-hooks.vp-verify-args */
const VP_VERIFY_PREFIX: readonly string[] = ["exec", "msch", "verify"];

/** @hime5 msch.git-hooks.vp-run-arg */
const VP_RUN_ARG = "run";

/** @hime5 msch.git-hooks.vp-task-index */
const VP_TASK_INDEX = 1;

/** @hime5 msch.git-hooks.vp-run-length */
const VP_RUN_LENGTH = 2;

/** @hime5 msch.git-hooks.vp-verify-length */
const VP_VERIFY_LENGTH = 4;

/** @hime5 msch.git-hooks.task-kind */
type EntryKind = "verify" | "run";

/** @hime5 msch.git-hooks.task-entry */
interface TaskEntry {
  readonly kind: EntryKind;
  readonly task: string;
}

const sameStrings = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length &&
  pipe(
    left,
    Arr.every((value, index) => value === right[index]),
  );

const entryOfLaunch = ({ program, args }: Launch): Option.Option<TaskEntry> => {
  if (program !== VP_PROGRAM) {
    return Option.none();
  }
  if (args.length === VP_RUN_LENGTH && Option.contains(Arr.head(args), VP_RUN_ARG)) {
    return pipe(
      Arr.get(args, VP_TASK_INDEX),
      Option.map((task): TaskEntry => ({ kind: "run", task })),
    );
  }
  if (
    args.length === VP_VERIFY_LENGTH &&
    sameStrings(Arr.take(args, VP_VERIFY_PREFIX.length), VP_VERIFY_PREFIX)
  ) {
    return pipe(
      Arr.get(args, VP_VERIFY_PREFIX.length),
      Option.map((task): TaskEntry => ({ kind: "verify", task })),
    );
  }
  return Option.none();
};

const dependsOf = (tasks: Section, named: string): readonly string[] =>
  pipe(listOf(sectionOf(tasks[named])["dependsOn"]), Arr.filter(Predicate.isString));

const tasksRunBy =
  (tasks: Section) =>
  (named: string): readonly string[] => {
    const seen = new Set<string>();
    const queue: string[] = [named];
    for (const current of queue) {
      if (!seen.has(current)) {
        seen.add(current);
        queue.push(...dependsOf(tasks, current));
      }
    }
    return [...seen];
  };

const launchCovers =
  (tasks: Section) =>
  (built: Launch) =>
  (given: Launch): boolean => {
    const builtEntry = entryOfLaunch(built);
    const givenEntry = entryOfLaunch(given);
    if (Option.isSome(builtEntry) && Option.isSome(givenEntry)) {
      return (
        builtEntry.value.kind === givenEntry.value.kind &&
        Arr.contains(tasksRunBy(tasks)(givenEntry.value.task), builtEntry.value.task)
      );
    }
    return built.program === given.program && sameStrings(built.args, given.args);
  };

/** @internal */
export const covers =
  (tasks: Section) =>
  (built: string) =>
  (command: unknown): boolean => {
    if (!Predicate.isString(command)) {
      return false;
    }
    const builtLaunches = launchesIn(built);
    const givenLaunches = launchesIn(command);
    return (
      Arr.isReadonlyArrayNonEmpty(builtLaunches) &&
      pipe(
        builtLaunches,
        Arr.every((expected) => pipe(givenLaunches, Arr.some(launchCovers(tasks)(expected)))),
      )
    );
  };

const commandsOf =
  (tasks: Section) =>
  (built: readonly string[], given: readonly string[]): readonly string[] => {
    const wraps = (command: string): boolean =>
      pipe(
        built,
        Arr.some((kept) => covers(tasks)(kept)(command)),
      );
    const kept = pipe(
      built,
      Arr.map((command) =>
        pipe(
          Arr.findFirst(given, covers(tasks)(command)),
          Option.getOrElse(() => command),
        ),
      ),
    );
    return Arr.dedupe([
      ...kept,
      ...pipe(
        given,
        Arr.filter((command) => !wraps(command)),
      ),
    ]);
  };

const definedHooks = (hooks: GitHooksSection): Readonly<Record<string, readonly string[]>> =>
  pipe(
    sectionOf(hooks),
    Rec.map((commands) => pipe(listOf(commands), Arr.filter(Predicate.isString))),
  );

/** @internal */
export const gitHooksOf = (tasks: Section, given: GitHooksSection = {}): GitHooksSection =>
  Rec.union(definedHooks(GIT_HOOKS), definedHooks(given), commandsOf(tasks));
