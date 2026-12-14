import { baseName, parent } from "@r_masseater/path-kit";
import { problemInFile } from "@r_masseater/repo-kit/problem";
import type { RuleName } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { extname, join, normalize } from "pathe";

import { parseScript } from "./test-references.ts";

/** @hime5 msch.url-loaded-test-scripts.rule */
const RULE: RuleName = "url-loaded-test-script";

/** @hime5 msch.url-loaded-test-scripts.suffixes */
const SUFFIXES: readonly string[] = [".test.worklet.ts"];

/** @hime5 msch.url-loaded-test-scripts.test-stem-suffixes */
const TEST_STEM_SUFFIXES: readonly string[] = [".test", ".spec"];

/** @hime5 msch.url-loaded-test-scripts.script-extensions */
const SCRIPT_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);

/** @hime5 msch.url-loaded-test-scripts.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.url-loaded-test-scripts.start */
const START = 0;

/** @hime5 msch.url-loaded-test-scripts.unloaded-message */
const UNLOADED_MESSAGE =
  "is not loaded by any test. A <name>.test.worklet.ts exists only for a test beside it to load by URL; delete it or load it from that test.";

/** @hime5 msch.url-loaded-test-scripts.relative-prefixes */
const RELATIVE_PREFIXES: readonly string[] = ["./", "../"];

/** @internal */
export const isUrlLoadedTestScript = (base: string): boolean =>
  pipe(
    SUFFIXES,
    Arr.some((suffix) => Str.endsWith(suffix)(base) && base.length > suffix.length),
  );

const isTestScript = (name: string): boolean => {
  const extension = extname(name);
  const stem = Str.slice(START, name.length - extension.length)(name);
  return (
    SCRIPT_EXTENSIONS.has(extension) &&
    pipe(
      TEST_STEM_SUFFIXES,
      Arr.some((suffix) => Str.endsWith(suffix)(stem)),
    )
  );
};

const literalOf = (node: Readonly<Record<string, unknown>>): Option.Option<string> => {
  if (node["type"] === "Literal" && Predicate.isString(node["value"])) {
    return Option.some(node["value"]);
  }
  if (node["type"] === "TemplateElement" && Predicate.isReadonlyObject(node["value"])) {
    const { raw } = node["value"];
    return Option.liftPredicate(raw, Predicate.isString);
  }
  return Option.none();
};

const stringsIn = (node: unknown): readonly string[] => {
  if (Arr.isArray(node)) {
    return pipe(node, Arr.flatMap(stringsIn));
  }
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  return [...Option.toArray(literalOf(node)), ...pipe(Rec.values(node), Arr.flatMap(stringsIn))];
};

const withoutQuery = (text: string): string => pipe(Str.split("?")(text), Arr.headNonEmpty);

const pointsAt =
  (referer: string, script: string) =>
  (text: string): boolean => {
    const path = withoutQuery(text);
    if (baseName(path) !== baseName(script)) {
      return false;
    }
    const relative = pipe(
      RELATIVE_PREFIXES,
      Arr.some((prefix) => Str.startsWith(prefix)(path)),
    );
    return !relative || normalize(join(parent(referer), path)) === script;
  };

const readStrings = Effect.fn("readStrings")(function* readStrings(
  root: string,
  name: string,
  script: string,
) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, name));
  if (Option.isNone(source) || !Str.includes(baseName(script))(source.value)) {
    return [];
  }
  const parsed = yield* Effect.promise(() => parseScript(name, source.value));
  return stringsIn(parsed.program);
});

const loadersOf = Effect.fn("loadersOf")(function* loadersOf(
  root: string,
  script: string,
  candidates: readonly string[],
) {
  const loaders = yield* Effect.forEach(
    candidates,
    (candidate) =>
      readStrings(root, candidate, script).pipe(
        Effect.map((strings) =>
          Option.liftPredicate(candidate, () =>
            pipe(strings, Arr.some(pointsAt(candidate, script))),
          ),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(loaders);
});

const problemsOf = Effect.fn("problemsOf")(function* problemsOf(
  root: string,
  script: string,
  candidates: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, script);
  const loaders = yield* loadersOf(root, script, candidates);
  const others = pipe(
    loaders,
    Arr.filter((loader) => !isTestScript(loader)),
  );
  const unloaded = pipe(
    Option.liftPredicate(UNLOADED_MESSAGE, () => Arr.isReadonlyArrayEmpty(loaders)),
    Option.map((message) => problemInFile(RULE)(file, message)),
    Option.toArray,
  );
  const loadedOutsideTests = pipe(
    others,
    Arr.map((loader) =>
      problemInFile(RULE)(
        file,
        `is loaded by ${loader}, which is not a test. Only tests may load a <name>.test.worklet.ts.`,
      ),
    ),
  );
  return [...unloaded, ...loadedOutsideTests];
});

/** @internal */
export const checkUrlLoadedTestScripts = Effect.fn("checkUrlLoadedTestScripts")(
  function* checkUrlLoadedTestScripts(root: string, names: readonly string[]) {
    const scripts = pipe(
      names,
      Arr.filter((name) => isUrlLoadedTestScript(baseName(name))),
    );
    const candidates = pipe(
      names,
      Arr.filter(
        (name) => SCRIPT_EXTENSIONS.has(extname(name)) && !isUrlLoadedTestScript(baseName(name)),
      ),
    );
    const found = yield* Effect.forEach(scripts, (script) => problemsOf(root, script, candidates), {
      concurrency: READ_CONCURRENCY,
    });
    return Arr.flatten(found);
  },
);
