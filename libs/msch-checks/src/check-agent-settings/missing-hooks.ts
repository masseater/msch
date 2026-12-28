import { positionOf } from "@r_masseater/msch-workspace/text-position";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { forEachChild, parse as parseShell } from "unbash";
import type { SyntaxNode, Word, WordPart } from "unbash";
import { isMap, isPair, isScalar, isSeq, parseDocument } from "yaml";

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

/** @hime5 msch.missing-hooks.project-variable */
const PROJECT_VARIABLE = "CLAUDE_PROJECT_DIR";

/** @hime5 msch.missing-hooks.plugin-variable */
const PLUGIN_VARIABLE = "CLAUDE_PLUGIN_ROOT";

/** @hime5 msch.missing-hooks.optional-prefix */
const OPTIONAL_PREFIX = "--env-file-if-exists=";

/** @hime5 msch.missing-hooks.plugin-root */
const PLUGIN_ROOT = "..";

/** @hime5 msch.missing-hooks.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.missing-hooks.hook-file */
interface HookFile {
  readonly root: string;
  readonly file: string;
  readonly base: string;
  readonly variable: string;
}

/** @hime5 msch.missing-hooks.reference */
interface Reference {
  readonly path: string;
  readonly index: number;
}

/** @hime5 msch.missing-hooks.start */
const START = 0;

/** @hime5 msch.missing-hooks.next */
const NEXT = 1;

/** @hime5 msch.missing-hooks.path-separator */
const PATH_SEPARATOR = "/";

const isPluginHooksFile = (name: string): boolean =>
  name === PLUGIN_HOOKS_FILE || Str.endsWith(PLUGIN_HOOKS_SUFFIX)(name);

const isVariablePart = (variable: string, part: WordPart): boolean => {
  if (part.type === "ParameterExpansion") {
    return part.parameter === variable;
  }
  if (part.type === "SimpleExpansion") {
    return part.text === `$${variable}`;
  }
  if (part.type === "DoubleQuoted") {
    return (
      part.parts.length === NEXT &&
      Option.exists(Arr.head(part.parts), (inner) => isVariablePart(variable, inner))
    );
  }
  return false;
};

const literalSuffixOf = ({ value }: WordPart & { readonly type: "Literal" }): string =>
  Str.slice(PATH_SEPARATOR.length)(value);

const pathFromParts = (variable: string, word: Word): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(word.parts),
    Option.filter((parts) => parts.length >= NEXT + NEXT),
    Option.flatMap((parts) =>
      Option.all({
        first: Arr.get(parts, START),
        second: Arr.get(parts, NEXT),
      }),
    ),
    Option.flatMap(({ first, second }) => {
      if (
        isVariablePart(variable, first) &&
        second.type === "Literal" &&
        Str.startsWith(PATH_SEPARATOR)(second.value)
      ) {
        return Option.some(literalSuffixOf(second));
      }
      return Option.none();
    }),
    Option.filter(Str.isNonEmpty),
  );

const referencesInText = (variable: string, text: string, index: number): readonly Reference[] => {
  const found: Reference[] = [];
  const walk = (node: SyntaxNode): void => {
    if (node.type === "Word" && !Str.startsWith(OPTIONAL_PREFIX)(node.value)) {
      found.push(
        ...pipe(
          pathFromParts(variable, node),
          Option.map((path): Reference => ({ path, index })),
          Option.toArray,
        ),
      );
    }
    forEachChild(node, walk);
  };
  walk(parseShell(text));
  return found;
};

const scalarReference = (node: unknown): Option.Option<Reference> => {
  if (!isScalar(node) || !Str.isString(node.value)) {
    return Option.none();
  }
  const index = Option.getOrElse(
    pipe(Option.fromNullishOr(node.range), Option.flatMap(Arr.head)),
    () => START,
  );
  return Option.some({ path: node.value, index });
};

const keyNameOf = (node: unknown): string => {
  if (isScalar(node) && Str.isString(node.value)) {
    return node.value;
  }
  return "";
};

const commandScalarsIn = (node: unknown): readonly Reference[] => {
  if (isPair(node)) {
    const key = keyNameOf(node.key);
    if (key === "command") {
      return Option.toArray(scalarReference(node.value));
    }
    if (key === "args" && isSeq(node.value)) {
      return pipe(node.value.items, Arr.map(scalarReference), Arr.getSomes);
    }
    return commandScalarsIn(node.value);
  }
  if (isMap(node) || isSeq(node)) {
    return pipe(node.items, Arr.flatMap(commandScalarsIn));
  }
  return [];
};

const referencesIn = (variable: string, source: string): readonly Reference[] => {
  const hooks = parseDocument(source).get("hooks", true);
  return pipe(
    commandScalarsIn(hooks),
    Arr.flatMap(({ path, index }) => referencesInText(variable, path, index)),
  );
};

const problemsIn = Effect.fn(function* problemsIn({ root, file, base, variable }: HookFile) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const source = text.value;
  const absent = yield* Effect.filter(referencesIn(variable, source), ({ path }) =>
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
        return [{ root, file, base: root, variable: PROJECT_VARIABLE }];
      }
      if (isPluginHooksFile(name)) {
        return [
          {
            root,
            file,
            base: files.join(files.dirname(file), PLUGIN_ROOT),
            variable: PLUGIN_VARIABLE,
          },
        ];
      }
      return [];
    }),
  );
  const found = yield* Effect.forEach(hookFiles, problemsIn, { concurrency: READ_CONCURRENCY });
  return Arr.flatten(found);
});
