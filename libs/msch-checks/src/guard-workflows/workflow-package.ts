import { defineRule } from "@r_masseater/fu4";
import { pairsOf } from "@r_masseater/fu4-rules/rules";
import { charAtOrEmpty, indexFrom } from "@r_masseater/msch-workspace/text-position";
import { namedWorkspaces, patternOf } from "@r_masseater/msch-workspace/workspace";
import { segments } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { inRepository } from "./repository-services.ts";
import { workflowReferences } from "./workflow-references.ts";
import { childOf, scalarsIn, stringOf } from "./yaml.ts";
import type { Located } from "./yaml.ts";

type NamedWorkspace = Effect.Success<ReturnType<typeof namedWorkspaces>>[number];

type Report = Parameters<Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["report"]>[0];

type YamlNode = NonNullable<
  Parameters<Parameters<typeof defineRule>[0]["check"]>[0]["source"]["yaml"]
>;

/** @hime5 msch.workflow-package.yaml-extensions */
const YAML_EXTENSIONS = new Set([".yml", ".yaml"]);

/** @hime5 msch.workflow-package.action-files */
const ACTION_FILES = new Set(["action.yml", "action.yaml"]);

/** @hime5 msch.workflow-package.separator */
const SEPARATOR = "/";

/** @hime5 msch.workflow-package.space */
const SPACE = " ";

/** @hime5 msch.workflow-package.start */
const START = 0;

/** @hime5 msch.workflow-package.step */
const STEP = 1;

/** @hime5 msch.workflow-package.filter-flags */
const FILTER_FLAGS: readonly string[] = ["--filter", "-F"];

/** @hime5 msch.workflow-package.first-line */
const FIRST_LINE: Located = { text: "", line: 1, column: 1 };

/** @hime5 msch.workflow-package.flag-match */
interface FlagMatch {
  readonly start: number;
  readonly after: number;
}

/** @hime5 msch.workflow-package.value-step */
interface ValueStep {
  readonly value: Option.Option<string>;
  readonly next: number;
}

const workflowNameOf = (filename: string): Option.Option<string> => {
  const [file, dir, root] = Arr.reverse(segments(filename));
  if (root !== ".github" || dir !== "workflows" || Predicate.isUndefined(file)) {
    return Option.none();
  }
  const ext = extname(file);
  if (!YAML_EXTENSIONS.has(ext)) {
    return Option.none();
  }
  const stem = Str.slice(START, file.length - ext.length)(file);
  if (Str.isNonEmpty(stem)) {
    return Option.some(stem);
  }
  return Option.none();
};

const actionNameOf = (filename: string): Option.Option<string> => {
  const [file, name, dir, root] = Arr.reverse(segments(filename));
  if (
    root !== ".github" ||
    dir !== "actions" ||
    Predicate.isUndefined(name) ||
    Predicate.isUndefined(file) ||
    !ACTION_FILES.has(file)
  ) {
    return Option.none();
  }
  if (Str.isNonEmpty(name)) {
    return Option.some(name);
  }
  return Option.none();
};

const isWhitespace = (char: string): boolean =>
  char === " " || char === "\t" || char === "\r" || char === "\n";

const earliestFlag = (text: string, cursor: number): Option.Option<FlagMatch> => {
  const candidates = pipe(
    FILTER_FLAGS,
    Arr.map((flag) =>
      pipe(
        indexFrom(text, flag, cursor),
        Option.map((start): FlagMatch => ({ start, after: start + flag.length })),
      ),
    ),
    Arr.getSomes,
  );
  let best = Option.none<FlagMatch>();
  for (const candidate of candidates) {
    if (Option.isNone(best) || candidate.start < best.value.start) {
      best = Option.some(candidate);
    }
  }
  return best;
};

const skipFlagSeparator = (text: string, after: number): Option.Option<number> => {
  const ch = charAtOrEmpty(text, after);
  if (ch === "=") {
    return Option.some(after + STEP);
  }
  if (!isWhitespace(ch)) {
    return Option.none();
  }
  let pos = after;
  while (pos < text.length && isWhitespace(charAtOrEmpty(text, pos))) {
    pos += STEP;
  }
  return Option.some(pos);
};

const isTokenStop = (ch: string): boolean => isWhitespace(ch) || ch === '"' || ch === "'";

const openQuoteOf = (text: string, startPos: number): Option.Option<string> => {
  const first = charAtOrEmpty(text, startPos);
  if (first === '"' || first === "'") {
    return Option.some(first);
  }
  return Option.none();
};

const readFilterToken = (text: string, startPos: number): ValueStep => {
  const quote = openQuoteOf(text, startPos);
  const start = Option.match(quote, {
    onNone: () => startPos,
    onSome: () => startPos + STEP,
  });
  const value = pipe(
    Arr.fromIterable(Str.slice(start)(text)),
    Arr.takeWhile((ch) => !isTokenStop(ch)),
    Arr.join(""),
  );
  const end = start + value.length;
  const closed = Option.match(quote, {
    onNone: () => true,
    onSome: (quoteChar) => charAtOrEmpty(text, end) === quoteChar,
  });
  if (closed && Str.isNonEmpty(value) && !Str.startsWith("$")(value)) {
    return { value: Option.some(value), next: end };
  }
  return { value: Option.none(), next: end };
};

const nextFilterStep = (text: string, cursor: number): Option.Option<ValueStep> =>
  pipe(
    earliestFlag(text, cursor),
    Option.map((match): ValueStep => {
      const beforeOk =
        match.start === START || Option.exists(Str.charAt(match.start - STEP)(text), isWhitespace);
      if (!beforeOk || match.after >= text.length) {
        return { value: Option.none(), next: match.after };
      }
      const valueStart = skipFlagSeparator(text, match.after);
      if (Option.isNone(valueStart)) {
        return { value: Option.none(), next: match.after };
      }
      return readFilterToken(text, valueStart.value);
    }),
  );

const filterValuesIn = (text: string): readonly string[] => {
  const values: string[] = [];
  let cursor = START;
  while (cursor < text.length) {
    const step = nextFilterStep(text, cursor);
    if (Option.isNone(step)) {
      return values;
    }
    if (Option.isSome(step.value.value)) {
      values.push(step.value.value.value);
    }
    cursor = step.value.next;
  }
  return values;
};

const packageMessage = (what: string, directory: string): string =>
  `${what} names the workspace ${directory}. A workflow or job made for one package does not scale: give the package a vp task and let the generic pipeline (verify, deploy, release, daily, task) find it.`;

const matching = (workspaces: readonly NamedWorkspace[], text: string): Option.Option<string> =>
  pipe(
    workspaces,
    Arr.findFirst(
      ({ names }) =>
        Arr.isReadonlyArrayNonEmpty(names) && Option.isSome(Str.match(patternOf(names))(text)),
    ),
    Option.map(({ directory }) => directory),
  );

const named = (workspaces: readonly NamedWorkspace[], text: string): Option.Option<string> =>
  Option.orElse(matching(workspaces, text), () =>
    matching(workspaces, pipe(text, Str.replaceAll("-", SPACE), Str.replaceAll("_", SPACE))),
  );

const containing = (workspaces: readonly NamedWorkspace[], path: string): Option.Option<string> =>
  pipe(
    workspaces,
    Arr.findFirst(
      ({ directory }) => path === directory || Str.startsWith(`${directory}${SEPARATOR}`)(path),
    ),
    Option.map(({ directory }) => directory),
  );

const filtersIn = (scalars: readonly Located[]): readonly Located[] =>
  pipe(
    scalars,
    Arr.flatMap(({ text, line, column }) =>
      pipe(
        filterValuesIn(text),
        Arr.map((value) => ({ text: value, line, column })),
      ),
    ),
  );

const findingFor = (
  what: string,
  found: Located,
  directory: Option.Option<string>,
): readonly Finding[] =>
  pipe(
    directory,
    Option.map((workspace): Finding => ({
      line: found.line,
      column: found.column,
      message: packageMessage(what, workspace),
    })),
    Option.toArray,
  );

type Finding = Pick<Report, "line" | "column" | "message">;

const namesIn = (stem: string, root: Option.Option<YamlNode>): readonly Located[] => [
  { ...FIRST_LINE, text: stem },
  ...pipe(root, childOf("name"), stringOf, Option.toArray),
  ...pipe(
    root,
    childOf("jobs"),
    Option.map((jobs) =>
      pipe(
        pairsOf(jobs),
        Arr.map(({ key }): Located => ({ text: key.value, line: key.line, column: key.column })),
      ),
    ),
    Option.getOrElse((): readonly Located[] => []),
  ),
];

const workflowFindings = (
  workspaces: readonly NamedWorkspace[],
  stem: string,
  root: YamlNode,
): readonly Finding[] => {
  const fromNames = pipe(
    namesIn(stem, Option.some(root)),
    Arr.flatMap((found) => findingFor(`"${found.text}"`, found, named(workspaces, found.text))),
  );
  const referenced = pipe(
    workflowReferences(root),
    Arr.filter(({ field }) => !Str.startsWith("on.")(field)),
    Arr.flatMap((found) => findingFor(found.field, found, containing(workspaces, found.path))),
  );
  const filtered = pipe(
    filtersIn(scalarsIn(root)),
    Arr.flatMap((found) =>
      findingFor(`--filter ${found.text}`, found, matching(workspaces, found.text)),
    ),
  );
  return [...fromNames, ...referenced, ...filtered];
};

/** @hime5 msch.workflow-package.rule */
export const workflowPackage = defineRule({
  meta: {
    description: "Reports workflows, jobs, actions and paths that are made for one workspace",
    kinds: ["workflow", "action"],
    readsOtherFiles: true,
  },
  check: ({ filename, project, source, report }) =>
    Effect.gen(function* checkPackages() {
      const workspaces = yield* namedWorkspaces(project.root);
      const asWorkflow = workflowNameOf(filename);
      const asAction = actionNameOf(filename);
      const found: readonly Finding[] = [
        ...pipe(
          asAction,
          Option.flatMap((name) => named(workspaces, name)),
          Option.map((directory): Finding => ({
            ...FIRST_LINE,
            message: packageMessage(
              `The action ${Option.getOrElse(asAction, () => "")}`,
              directory,
            ),
          })),
          Option.toArray,
        ),
        ...pipe(
          Option.all([asWorkflow, Option.fromNullishOr(source.yaml)]),
          Option.map(([stem, root]) => workflowFindings(workspaces, stem, root)),
          Option.getOrElse((): readonly Finding[] => []),
        ),
      ];
      for (const each of found) {
        report(each);
      }
    }).pipe(inRepository),
});
