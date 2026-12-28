import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { groupOf } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.missing-hooks.rule */
const RULE: RuleName = "missing-hook";

/** @hime5 msch.missing-hooks.settings-file */
const SETTINGS_FILE = ".claude/settings.json";

/** @hime5 msch.missing-hooks.plugin-hooks-file */
const PLUGIN_HOOKS_FILE = "hooks/hooks.json";

/** @hime5 msch.missing-hooks.plugin-hooks-suffix */
const PLUGIN_HOOKS_SUFFIX = `/${PLUGIN_HOOKS_FILE}`;

/** @hime5 msch.missing-hooks.project-path */
const PROJECT_PATH =
  /(?<optional>--env-file-if-exists=)?\$\{?CLAUDE_PROJECT_DIR\}?(?:\\")?\/(?<path>[\w.@/-]+)/gu;

/** @hime5 msch.missing-hooks.plugin-path */
const PLUGIN_PATH =
  /(?<optional>--env-file-if-exists=)?\$\{?CLAUDE_PLUGIN_ROOT\}?(?:\\")?\/(?<path>[\w.@/-]+)/gu;

/** @hime5 msch.missing-hooks.plugin-root */
const PLUGIN_ROOT = "..";

/** @hime5 msch.missing-hooks.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.missing-hooks.hook-file */
interface HookFile {
  readonly root: string;
  readonly file: string;
  readonly base: string;
  readonly pattern: RegExp;
}

/** @hime5 msch.missing-hooks.reference */
interface Reference {
  readonly path: string;
  readonly index: number;
}

/** @hime5 msch.missing-hooks.start */
const START = 0;

const isPluginHooksFile = (name: string): boolean =>
  name === PLUGIN_HOOKS_FILE || Str.endsWith(PLUGIN_HOOKS_SUFFIX)(name);

const referenceOf = (found: RegExpMatchArray): readonly Reference[] =>
  pipe(
    groupOf("path")(found),
    Option.filter(() => Option.isNone(groupOf("optional")(found))),
    Option.map((path): Reference => ({ path, index: found.index ?? START })),
    Option.toArray,
  );

const referencesIn = (pattern: RegExp, source: string): readonly Reference[] =>
  pipe(Arr.fromIterable(Str.matchAll(pattern)(source)), Arr.flatMap(referenceOf));

const problemsIn = Effect.fn(function* problemsIn({ root, file, base, pattern }: HookFile) {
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

/** @internal */
export const checkMissingHooks = Effect.fn(function* checkMissingHooks(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.listedFiles(root);
  const hookFiles = pipe(
    listed,
    Arr.flatMap((name): readonly HookFile[] => {
      const file = files.join(root, name);
      if (name === SETTINGS_FILE) {
        return [{ root, file, base: root, pattern: PROJECT_PATH }];
      }
      if (isPluginHooksFile(name)) {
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
