import { AGENTS_FILE, CLAUDE_FILE } from "@r_masseater/glossary";
import { splitAtTask } from "@r_masseater/msch-workspace/command-operands";
import { firstLines } from "@r_masseater/msch-workspace/first-lines";
import {
  gfmDescendants,
  isShellCodeLanguage,
  readGfm,
} from "@r_masseater/msch-workspace/gfm-markdown";
import { launchesIn } from "@r_masseater/msch-workspace/shell-launches";
import { positionOf, startOffsetOf } from "@r_masseater/msch-workspace/text-position";
import { ancestors } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Result,
  String as Str,
  pipe,
} from "effect";

import { GivenTaskGraph, hasTask, listedTasks } from "./task-graph.ts";
import type { TaskGraph } from "./task-graph.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.commands.rule */
const RULE: RuleName = "documented-commands";

/** @hime5 msch.commands.documents */
const DOCUMENTS = ["*AGENTS.md", "*CLAUDE.md"];

/** @hime5 msch.commands.document-names */
const DOCUMENT_NAMES: ReadonlySet<string> = new Set([AGENTS_FILE, CLAUDE_FILE]);

/** @hime5 msch.commands.vp-program */
const VP_PROGRAM = "vp";

/** @hime5 msch.commands.run-arg */
const RUN_ARG = "run";

/** @hime5 msch.commands.start */
const START = 0;

/** @hime5 msch.commands.placeholder-characters */
const PLACEHOLDER_CHARACTERS: readonly string[] = ["<", ">", "*", "{", "}", "$"];

const hasPlaceholder = (token: string): boolean =>
  pipe(
    PLACEHOLDER_CHARACTERS,
    Arr.some((character) => Str.includes(character)(token)),
  );

/** @hime5 msch.commands.root */
const ROOT = ".";

/** @hime5 msch.commands.separator */
const SEPARATOR = "/";

/** @hime5 msch.commands.end-of-options */
const END_OF_OPTIONS = "--";

/** @hime5 msch.commands.task-separator */
const TASK_SEPARATOR = "#";

/** @hime5 msch.commands.local-prefix */
const LOCAL_PREFIX = "./";

/** @hime5 msch.commands.filter-flags */
const FILTER_FLAGS: ReadonlySet<string> = new Set(["--filter", "-F"]);

/** @hime5 msch.commands.filter-assignment */
const FILTER_ASSIGNMENT = "--filter=";

/** @hime5 msch.commands.recursive-flags */
const RECURSIVE_FLAGS: ReadonlySet<string> = new Set(["-r", "--recursive"]);

/** @hime5 msch.commands.root-flags */
const ROOT_FLAGS: ReadonlySet<string> = new Set(["-w", "--workspace-root"]);

/** @hime5 msch.commands.step */
const STEP = 1;

/** @hime5 msch.commands.tail */
const TAIL = 1;

/** @hime5 msch.commands.head */
const HEAD = 1;

/** @hime5 msch.commands.file-start */
const FILE_START = 1;

/** @hime5 msch.commands.scope */
type Scope =
  | { readonly kind: "here" }
  | { readonly kind: "root" }
  | { readonly kind: "anywhere" }
  | { readonly kind: "package"; readonly name: string };

/** @hime5 msch.commands.invocation */
interface Invocation {
  readonly task: string;
  readonly scope: Scope;
}

/** @hime5 msch.commands.document */
interface Document {
  readonly file: string;
  readonly text: string;
}

const optionsOf = (args: readonly string[]): readonly string[] =>
  pipe(
    args,
    Arr.takeWhile((token) => token !== END_OF_OPTIONS),
  );

const filterOf = (tokens: readonly string[]): Option.Option<string> =>
  pipe(
    tokens,
    Arr.findFirstIndex((token) => FILTER_FLAGS.has(token)),
    Option.flatMap((index) => Arr.get(tokens, index + STEP)),
    Option.orElse(() =>
      pipe(
        tokens,
        Arr.findFirst(Str.startsWith(FILTER_ASSIGNMENT)),
        Option.map(Str.slice(FILTER_ASSIGNMENT.length)),
      ),
    ),
  );

const hasAny =
  (flags: ReadonlySet<string>) =>
  (tokens: readonly string[]): boolean =>
    pipe(
      tokens,
      Arr.some((token) => flags.has(token)),
    );

const scopeOf = (tokens: readonly string[]): Scope => {
  const filter = filterOf(tokens);
  if (Option.isSome(filter)) {
    return { kind: "package", name: filter.value };
  }
  if (hasAny(RECURSIVE_FLAGS)(tokens)) {
    return { kind: "anywhere" };
  }
  if (hasAny(ROOT_FLAGS)(tokens)) {
    return { kind: "root" };
  }
  return { kind: "here" };
};

const invocationOf =
  (tokens: readonly string[]) =>
  (specifier: string): Invocation => {
    const [owner, ...rest] = Str.split(specifier, TASK_SEPARATOR);
    return pipe(
      Arr.head(rest),
      Option.match({
        onNone: (): Invocation => ({ task: specifier, scope: scopeOf(tokens) }),
        onSome: (task): Invocation => ({ task, scope: { kind: "package", name: owner } }),
      }),
    );
  };

const parsed = (args: readonly string[]): Option.Option<Invocation> => {
  const tokens = optionsOf(args);
  const { options, operand } = splitAtTask(tokens);
  return pipe(
    operand,
    Option.filter(() => !pipe(tokens, Arr.some(hasPlaceholder))),
    Option.map(invocationOf(options)),
  );
};

const ancestorsOf = (file: string): readonly string[] => [
  ...Arr.dropRight(ancestors(file), TAIL),
  ROOT,
];

const named =
  (graph: TaskGraph, name: string) =>
  (directory: string): boolean =>
    directory === Str.replace(LOCAL_PREFIX, "")(name) ||
    pipe(
      Rec.get(graph.packages, directory),
      Option.exists((found) => found.name === name),
    );

const packagesOf =
  (graph: TaskGraph, file: string) =>
  (scope: Scope): readonly string[] => {
    const directories = Rec.keys(graph.packages);
    if (scope.kind === "anywhere") {
      return directories;
    }
    if (scope.kind === "root") {
      return [ROOT];
    }
    if (scope.kind === "package") {
      return pipe(directories, Arr.filter(named(graph, scope.name)));
    }
    return pipe(
      ancestorsOf(file),
      Arr.findFirst((directory) => Rec.has(graph.packages, directory)),
      Option.toArray,
    );
  };

const whereOf = (scope: Scope, file: string): string => {
  if (scope.kind === "anywhere") {
    return "any package";
  }
  if (scope.kind === "root") {
    return "the workspace root";
  }
  if (scope.kind === "package") {
    return `package ${scope.name}`;
  }
  return `the package that holds ${file}`;
};

const isMissing =
  (graph: TaskGraph, file: string) =>
  ({ task, scope }: Invocation): boolean =>
    !pipe(
      packagesOf(graph, file)(scope),
      Arr.some((directory) => hasTask(graph)(directory, task)),
    );

/** @hime5 msch.commands.found-command */
interface FoundCommand {
  readonly raw: string;
  readonly args: readonly string[];
  readonly offset: number;
}

const isShellCode = (node: Readonly<Record<string, unknown>>): boolean => {
  if (node["type"] !== "code") {
    return false;
  }
  const { lang } = node;
  if (!Predicate.isString(lang) || Str.isEmpty(lang)) {
    return true;
  }
  return isShellCodeLanguage(lang);
};

const fenceBodyStart = (source: string, fenceStart: number): number => {
  const rest = Str.slice(fenceStart)(source);
  return pipe(
    Str.indexOf("\n")(rest),
    Option.match({
      onNone: () => fenceStart,
      onSome: (offset) => fenceStart + offset + "\n".length,
    }),
  );
};

const commandOffsetIn = (snippet: string, cursor: number): readonly [number, number] => {
  const rest = Str.slice(cursor)(snippet);
  return pipe(
    Str.indexOf(VP_PROGRAM)(rest),
    Option.match({
      onNone: () => [cursor, cursor] as const,
      onSome: (relative) => {
        const at = cursor + relative;
        return [at + VP_PROGRAM.length, at] as const;
      },
    }),
  );
};

const commandsInSnippet = (snippet: string, offset: number): readonly FoundCommand[] => {
  const launches = pipe(
    launchesIn(snippet),
    Arr.filter(
      (launch) => launch.program === VP_PROGRAM && Option.contains(Arr.head(launch.args), RUN_ARG),
    ),
  );
  const [, found] = Arr.mapAccum(launches, START, (cursor, launch) => {
    const [nextCursor, relative] = commandOffsetIn(snippet, cursor);
    const args = Arr.drop(launch.args, HEAD);
    return [
      nextCursor,
      {
        raw: `\`${Arr.join([VP_PROGRAM, RUN_ARG, ...args], " ")}\``,
        args,
        offset: offset + relative,
      } satisfies FoundCommand,
    ];
  });
  return found;
};

const commandsIn = (
  source: string,
  node: Readonly<Record<string, unknown>>,
): readonly FoundCommand[] => {
  const { value } = node;
  if (node["type"] === "inlineCode" && Predicate.isString(value)) {
    return commandsInSnippet(value, startOffsetOf(node));
  }
  if (isShellCode(node) && Predicate.isString(value)) {
    return commandsInSnippet(value, fenceBodyStart(source, startOffsetOf(node)));
  }
  return [];
};

const commandsInText = (text: string): readonly FoundCommand[] =>
  pipe(
    gfmDescendants(readGfm(text)),
    Arr.flatMap((node) => commandsIn(text, node)),
  );

const problemsIn = (
  graph: TaskGraph,
  absolute: (file: string) => string,
  { file, text }: Document,
): readonly Problem[] =>
  pipe(
    commandsInText(text),
    Arr.flatMap(({ raw, args, offset }) =>
      pipe(
        parsed(args),
        Option.filter(isMissing(graph, file)),
        Option.map(({ task, scope }): Problem => ({
          file: absolute(file),
          ...positionOf(text)(offset),
          rule: RULE,
          message: `${raw} runs task ${task}, but ${whereOf(scope, file)} has no such task. Fix the command or the task`,
        })),
        Option.toArray,
      ),
    ),
  );

const isDocument = (file: string): boolean =>
  pipe(
    Str.split(file, SEPARATOR),
    Arr.last,
    Option.exists((name) => DOCUMENT_NAMES.has(name)),
  );

/** @internal */
export const checkDocumentedCommands = Effect.fn(function* checkDocumentedCommands(root: string) {
  const files = yield* RepositoryFiles;
  const listed = yield* files.trackedFiles(root, DOCUMENTS);
  const documents = yield* Effect.forEach(
    pipe(listed, Arr.filter(isDocument)),
    (file) =>
      files
        .readFile(files.join(root, file))
        .pipe(Effect.map(Option.map((text): Document => ({ file, text })))),
    { concurrency: "unbounded" },
  );
  const commanded = pipe(
    Arr.getSomes(documents),
    Arr.filter(({ text }) => Arr.isReadonlyArrayNonEmpty(commandsInText(text))),
  );
  if (!Arr.isReadonlyArrayNonEmpty(commanded)) {
    return [];
  }
  const given = yield* GivenTaskGraph;
  const absolute = (file: string): string => files.join(root, file);
  const listedGraph = yield* Option.match(given, {
    onNone: () => listedTasks(root),
    onSome: (graph) => Effect.succeed(Result.succeed(graph)),
  });
  return Result.match(listedGraph, {
    onFailure: (reason): readonly Problem[] => [
      {
        file: absolute(Arr.headNonEmpty(commanded).file),
        line: FILE_START,
        column: FILE_START,
        rule: RULE,
        message: `msch could not list the tasks. ${firstLines(reason)}`,
      },
    ],
    onSuccess: (graph) =>
      pipe(
        commanded,
        Arr.flatMap((document) => problemsIn(graph, absolute, document)),
      ),
  });
});
