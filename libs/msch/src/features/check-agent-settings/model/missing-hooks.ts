import { groupOf } from "@r_masseater/node-repo/text";
import type { Problem, RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

import { positionOf } from "#/shared/lib/text-position.ts";

/**
 * Rule reported when a hook command points at a file that does not exist.
 * @hime5 msch.missing-hooks.rule
 */
const RULE: RuleName = "missing-hook";

/**
 * Matches the project Claude Code settings, whose hook paths are relative to the project directory.
 * @hime5 msch.missing-hooks.settings-file
 */
const SETTINGS_FILE = /^\.claude\/settings\.json$/u;

/**
 * Matches a plugin's hook settings, whose paths are relative to the plugin root.
 * @hime5 msch.missing-hooks.plugin-hooks-file
 */
const PLUGIN_HOOKS_FILE = /(?:^|\/)hooks\/hooks\.json$/u;

/**
 * Finds paths under the project directory variable in hook commands, marking those passed as
 * optional env files.
 * @hime5 msch.missing-hooks.project-path
 */
const PROJECT_PATH =
  /(?<optional>--env-file-if-exists=)?\$\{?CLAUDE_PROJECT_DIR\}?(?:\\")?\/(?<path>[\w.@/-]+)/gu;

/**
 * Finds paths under the plugin root variable in hook commands, marking those passed as optional env
 * files.
 * @hime5 msch.missing-hooks.plugin-path
 */
const PLUGIN_PATH =
  /(?<optional>--env-file-if-exists=)?\$\{?CLAUDE_PLUGIN_ROOT\}?(?:\\")?\/(?<path>[\w.@/-]+)/gu;

/**
 * Relative step from a plugin's hooks directory up to the plugin root.
 * @hime5 msch.missing-hooks.plugin-root
 */
const PLUGIN_ROOT = "..";

/**
 * How many hook settings files are read at once.
 * @hime5 msch.missing-hooks.read-concurrency
 */
const READ_CONCURRENCY = 16;

/**
 * Hook settings file to check, with the directory its paths resolve against and the pattern that
 * finds them.
 */
interface HookFile {
  readonly root: string;
  readonly file: string;
  readonly base: string;
  readonly pattern: RegExp;
}

/** Path a hook command runs and where it appears in the file. */
interface Reference {
  readonly path: string;
  readonly index: number;
}

/**
 * Offset used when a match carries no position.
 * @hime5 msch.missing-hooks.start
 */
const START = 0;

/**
 * Takes the referenced path from a match, skipping optional env files that may legitimately be
 * absent.
 */
const referenceOf = (found: RegExpMatchArray): readonly Reference[] =>
  pipe(
    groupOf("path")(found),
    Option.filter(() => Option.isNone(groupOf("optional")(found))),
    Option.map((path): Reference => ({ path, index: found.index ?? START })),
    Option.toArray,
  );

/** Collects every required path that hook commands in a file reference. */
const referencesIn = (pattern: RegExp, source: string): readonly Reference[] =>
  pipe(Arr.fromIterable(Str.matchAll(pattern)(source)), Arr.flatMap(referenceOf));

/** Reports referenced paths that neither exist nor are ignored build outputs. */
const problemsIn = Effect.fn("problemsIn")(function* problemsIn({
  root,
  file,
  base,
  pattern,
}: HookFile) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const source = text.value;
  const absent = yield* Effect.filter(referencesIn(pattern, source), ({ path }) =>
    files.exists(files.join(base, path)).pipe(Effect.map((exists) => !exists)),
  );
  const targetOf = ({ path }: Reference): string => files.join(base, path);
  const built = yield* files.ignoredPaths(root, pipe(absent, Arr.map(targetOf)));
  const missing = pipe(
    absent,
    Arr.filter((reference) => !Arr.contains(built, targetOf(reference))),
  );
  return pipe(
    missing,
    Arr.map(({ path, index }): Problem => ({
      file,
      ...positionOf(source)(index),
      rule: RULE,
      message: `runs ${path}, which does not exist. The hook fails every time it fires. Point it at a file that exists or remove the hook.`,
    })),
  );
});

/**
 * Catches hooks that would fail every time they fire, by checking the files their commands run in
 * settings and plugin hook files.
 * @internal
 */
export const checkMissingHooks = Effect.fn("checkMissingHooks")(function* checkMissingHooks(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const hookFiles = pipe(
    listed,
    Arr.flatMap((name): readonly HookFile[] => {
      const file = files.join(root, name);
      if (SETTINGS_FILE.test(name)) {
        return [{ root, file, base: root, pattern: PROJECT_PATH }];
      }
      if (PLUGIN_HOOKS_FILE.test(name)) {
        return [
          { root, file, base: files.join(files.dirname(file), PLUGIN_ROOT), pattern: PLUGIN_PATH },
        ];
      }
      return [];
    }),
  );
  const found = yield* Effect.forEach(hookFiles, problemsIn, { concurrency: READ_CONCURRENCY });
  return Arr.flatten(found);
});
