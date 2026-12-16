import { baseName, parent } from "@r_masseater/quinvaro/path";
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

/** @hime5 msch.test-only-scripts.rule */
const RULE: RuleName = "test-only-script";

/** @hime5 msch.test-only-scripts.kind */
interface TestOnlyScript {
  readonly suffix: string;
  readonly purpose: string;
  readonly runner: Option.Option<string>;
}

/** @hime5 msch.test-only-scripts.kinds */
const KINDS: readonly TestOnlyScript[] = [
  {
    suffix: ".test.worklet.ts",
    purpose: "a script that a test beside it loads by URL, such as an AudioWorklet",
    runner: Option.none(),
  },
  {
    suffix: ".test.kit.ts",
    purpose:
      "the setup that tests beside it share when they run under claude-code/testing, which takes no setup files",
    runner: Option.some("claude-code/testing"),
  },
];

/** @hime5 msch.test-only-scripts.test-stem-suffixes */
const TEST_STEM_SUFFIXES: readonly string[] = [".test", ".spec"];

/** @hime5 msch.test-only-scripts.script-extensions */
const SCRIPT_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);

/** @hime5 msch.test-only-scripts.read-concurrency */
const READ_CONCURRENCY = 8;

/** @hime5 msch.test-only-scripts.start */
const START = 0;

/** @hime5 msch.test-only-scripts.relative-prefixes */
const RELATIVE_PREFIXES: readonly string[] = ["./", "../"];

const kindOf = (base: string): Option.Option<TestOnlyScript> =>
  Arr.findFirst(KINDS, ({ suffix }) => Str.endsWith(suffix)(base) && base.length > suffix.length);

/** @internal */
export const isTestOnlyScript = (base: string): boolean => Option.isSome(kindOf(base));

const withoutExtension = (path: string): string => {
  const extension = extname(path);
  if (!SCRIPT_EXTENSIONS.has(extension)) {
    return path;
  }
  return Str.slice(START, path.length - extension.length)(path);
};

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
    const path = withoutExtension(withoutQuery(text));
    const target = withoutExtension(script);
    if (baseName(path) !== baseName(target)) {
      return false;
    }
    const relative = pipe(
      RELATIVE_PREFIXES,
      Arr.some((prefix) => Str.startsWith(prefix)(path)),
    );
    return !relative || normalize(join(parent(referer), path)) === target;
  };

const readStrings = Effect.fn("readStrings")(function* readStrings(
  root: string,
  name: string,
  script: string,
) {
  const files = yield* RepositoryFiles;
  const source = yield* files.readFile(files.join(root, name));
  if (Option.isNone(source) || !Str.includes(baseName(withoutExtension(script)))(source.value)) {
    return [];
  }
  const parsed = yield* Effect.promise(() => parseScript(name, source.value));
  return stringsIn(parsed.program);
});

/** @hime5 msch.test-only-scripts.loader */
interface Loader {
  readonly name: string;
  readonly strings: readonly string[];
}

const loadersOf = Effect.fn("loadersOf")(function* loadersOf(
  root: string,
  script: string,
  candidates: readonly string[],
) {
  const loaders = yield* Effect.forEach(
    candidates,
    (name) =>
      readStrings(root, name, script).pipe(
        Effect.map((strings) =>
          Option.liftPredicate({ name, strings }, () =>
            pipe(strings, Arr.some(pointsAt(name, script))),
          ),
        ),
      ),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.getSomes(loaders);
});

const misplacedUse =
  (kind: TestOnlyScript) =>
  ({ name, strings }: Loader): Option.Option<string> => {
    if (!isTestScript(name)) {
      return Option.some(
        `is used by ${name}, which is not a test. Only tests may use a <name>${kind.suffix}.`,
      );
    }
    return pipe(
      kind.runner,
      Option.filter((runner) => !Arr.contains(strings, runner)),
      Option.map(
        (runner) =>
          `is used by ${name}, which does not run under ${runner}. Give that test its setup through the setupFiles of its runner instead of a <name>${kind.suffix}.`,
      ),
    );
  };

const problemsOf = Effect.fn("problemsOf")(function* problemsOf(
  root: string,
  script: string,
  candidates: readonly string[],
) {
  const files = yield* RepositoryFiles;
  const file = files.join(root, script);
  const kind = Option.getOrThrow(kindOf(baseName(script)));
  const loaders = yield* loadersOf(root, script, candidates);
  const unused = pipe(
    Option.liftPredicate(
      `is not used by any test. A <name>${kind.suffix} holds only ${kind.purpose}; delete it or use it from that test.`,
      () => Arr.isReadonlyArrayEmpty(loaders),
    ),
    Option.toArray,
  );
  const misplaced = pipe(loaders, Arr.map(misplacedUse(kind)), Arr.getSomes);
  return pipe(
    [...unused, ...misplaced],
    Arr.map((message) => problemInFile(RULE)(file, message)),
  );
});

/** @internal */
export const checkTestOnlyScripts = Effect.fn("checkTestOnlyScripts")(
  function* checkTestOnlyScripts(root: string, names: readonly string[]) {
    const scripts = pipe(
      names,
      Arr.filter((name) => isTestOnlyScript(baseName(name))),
    );
    const candidates = pipe(
      names,
      Arr.filter(
        (name) => SCRIPT_EXTENSIONS.has(extname(name)) && !isTestOnlyScript(baseName(name)),
      ),
    );
    const found = yield* Effect.forEach(scripts, (script) => problemsOf(root, script, candidates), {
      concurrency: READ_CONCURRENCY,
    });
    return Arr.flatten(found);
  },
);
