import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { UserConfig } from "vite-plus";

import { listOf, sectionOf } from "./config-sections.ts";
import type { Section } from "./config-sections.ts";

export type GitHooksSection = NonNullable<UserConfig["gitHooks"]>;

/** @hime5 msch.git-hooks.reinstall-command */
const REINSTALL = "vp install";

/** @hime5 msch.git-hooks.verify-entry */
const VERIFY_ENTRY = "vp exec msch verify ";

/** @hime5 msch.git-hooks.pre-push-verify */
const PRE_PUSH_VERIFY = `${VERIFY_ENTRY}verify`;

/** @hime5 msch.git-hooks.git-hooks */
export const GIT_HOOKS = {
  "pre-commit": ["vp staged", "vp exec msch --staged"],
  "commit-msg": ['vp exec msch --commit-msg "$1"'],
  "pre-push": ["vp exec msch --pre-push", PRE_PUSH_VERIFY],
  "post-checkout": [`[ "$3" = 0 ] || ${REINSTALL}`],
  "post-merge": [REINSTALL],
  "post-rewrite": [REINSTALL],
} as const satisfies GitHooksSection;

/** @hime5 msch.git-hooks.run-prefix */
const RUN_PREFIX = "vp run ";

/** @hime5 msch.git-hooks.entry-prefixes */
const ENTRY_PREFIXES = [RUN_PREFIX, VERIFY_ENTRY] as const;

const tasksRunBy =
  (tasks: Section) =>
  (prefix: string) =>
  (command: string): readonly string[] => {
    const named = Str.slice(prefix.length)(command);
    const dependsOn = listOf(sectionOf(tasks[named])["dependsOn"]);
    return [named, ...pipe(dependsOn, Arr.filter(Predicate.isString))];
  };

const entryCommandOf =
  (prefix: string) =>
  (command: string): Option.Option<string> =>
    pipe(
      Str.lastIndexOf(prefix)(command),
      Option.map((index) => Str.slice(index)(command)),
    );

const coversByEntry =
  (tasks: Section) =>
  (built: string) =>
  (command: string) =>
  (prefix: string): boolean =>
    Str.startsWith(prefix)(built) &&
    pipe(
      entryCommandOf(prefix)(command),
      Option.exists((run) =>
        Arr.contains(tasksRunBy(tasks)(prefix)(run), Str.slice(prefix.length)(built)),
      ),
    );

/** @internal */
export const covers =
  (tasks: Section) =>
  (built: string) =>
  (command: unknown): boolean =>
    Predicate.isString(command) &&
    (Str.endsWith(built)(command) ||
      pipe(ENTRY_PREFIXES, Arr.some(coversByEntry(tasks)(built)(command))));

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
