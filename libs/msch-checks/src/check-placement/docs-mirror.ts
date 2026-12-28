import { AGENTS_FILE, CLAUDE_FILE, MARKDOWN_EXTENSION, SKILL_FILE } from "@r_masseater/glossary";
import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import { baseName } from "@r_masseater/quinvaro";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Order, Predicate, String as Str, pipe } from "effect";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.docs-mirror.rule */
const RULE: RuleName = "docs-mirror";

/** @hime5 msch.docs-mirror.doc-names */
const DOCS = new Set([
  `README${MARKDOWN_EXTENSION}`,
  AGENTS_FILE,
  `ARCHITECTURE${MARKDOWN_EXTENSION}`,
  CLAUDE_FILE,
  SKILL_FILE,
]);

/** @hime5 msch.docs-mirror.mirror-limit */
const MIRROR_LIMIT = 3;

/** @hime5 msch.docs-mirror.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.docs-mirror.text-node-types */
const TEXT_NODE_TYPES = new Set(["text", "inlineCode", "code"]);

/** @hime5 msch.docs-mirror.start */
const START = 0;

/** @hime5 msch.docs-mirror.previous-offset */
const PREVIOUS_OFFSET = 1;

/** @hime5 msch.docs-mirror.workspace */
interface Workspace {
  readonly directory: string;
  readonly names: readonly string[];
}

/** @hime5 msch.docs-mirror.mention */
interface Mention {
  readonly directory: string;
  readonly offset: number;
}

/** @hime5 msch-checks.docs-mirror.text-span */
interface TextSpan {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

const isWordChar = (ch: string): boolean =>
  (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === "_";

const isBeforeBlocked = (ch: string): boolean =>
  isWordChar(ch) || ch === "@" || ch === "/" || ch === "." || ch === "-";

const isAfterBlocked = (ch: string): boolean =>
  isWordChar(ch) || ch === "@" || ch === "." || ch === "-";

const numberField = (
  object: Readonly<Record<string, unknown>>,
  key: string,
): Option.Option<number> => Option.liftPredicate(object[key], Predicate.isNumber);

const spanOfNode = (node: Readonly<Record<string, unknown>>): Option.Option<TextSpan> => {
  if (!Predicate.isString(node["type"]) || !TEXT_NODE_TYPES.has(node["type"])) {
    return Option.none();
  }
  const text = Option.liftPredicate(node["value"], Predicate.isString);
  const position = Option.liftPredicate(node["position"], Predicate.isReadonlyObject);
  return pipe(
    position,
    Option.flatMap((pos) => {
      const startPos = Option.liftPredicate(pos["start"], Predicate.isReadonlyObject);
      const endPos = Option.liftPredicate(pos["end"], Predicate.isReadonlyObject);
      return Option.all({
        text,
        from: pipe(
          startPos,
          Option.flatMap((point) => numberField(point, "offset")),
        ),
        to: pipe(
          endPos,
          Option.flatMap((point) => numberField(point, "offset")),
        ),
      });
    }),
  );
};

const textSpansIn = (node: unknown): readonly TextSpan[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  const own = Option.toArray(spanOfNode(node));
  const { children } = node;
  if (!Arr.isArray(children)) {
    return own;
  }
  return [...own, ...pipe(children, Arr.flatMap(textSpansIn))];
};

const isBoundedAt = (text: string, index: number, length: number): boolean => {
  const before = pipe(
    Option.liftPredicate(index, (current) => current > START),
    Option.flatMap((current) => Option.fromUndefinedOr(text[current - PREVIOUS_OFFSET])),
  );
  const after = Option.fromUndefinedOr(text[index + length]);
  return !Option.exists(before, isBeforeBlocked) && !Option.exists(after, isAfterBlocked);
};

const firstBoundedIndex = (text: string, name: string, from = START): Option.Option<number> =>
  pipe(
    Str.indexOf(name)(Str.slice(from)(text)),
    Option.flatMap((relative) => {
      const index = from + relative;
      if (isBoundedAt(text, index, name.length)) {
        return Option.some(index);
      }
      return firstBoundedIndex(text, name, index + PREVIOUS_OFFSET);
    }),
  );

const offsetInSource = (source: string, span: TextSpan, indexInValue: number): number => {
  const raw = Str.slice(span.from, span.to)(source);
  const valueStart = Option.getOrElse(Str.indexOf(span.text)(raw), () => START);
  return span.from + valueStart + indexInValue;
};

const byOffset = Order.mapInput(Order.Number, (mention: Mention) => mention.offset);

const mentionInSpan =
  (source: string, directory: string, name: string) =>
  (span: TextSpan): Option.Option<Mention> =>
    pipe(
      firstBoundedIndex(span.text, name),
      Option.map((index) => ({ directory, offset: offsetInSource(source, span, index) })),
    );

const firstMention = (
  source: string,
  spans: readonly TextSpan[],
  workspace: Workspace,
): Option.Option<Mention> => {
  const mentions = pipe(
    workspace.names,
    Arr.flatMap((name) =>
      pipe(
        spans,
        Arr.flatMap((span) =>
          Option.toArray(mentionInSpan(source, workspace.directory, name)(span)),
        ),
      ),
    ),
  );
  return Arr.head(Arr.sort(mentions, byOffset));
};

const ownerOf =
  (doc: string) =>
  (workspace: Workspace): boolean =>
    Str.startsWith(`${workspace.directory}/`)(doc);

const describe = (mentions: readonly Mention[]): string =>
  pipe(
    mentions,
    Arr.map(({ directory }) => `\`${directory}\``),
    Arr.join(", "),
  );

const problemFor = (
  file: string,
  source: string,
  mentions: readonly Mention[],
): readonly Problem[] =>
  pipe(
    Arr.head(mentions),
    Option.filter(() => mentions.length >= MIRROR_LIMIT),
    Option.map(({ offset }): Problem => {
      const { line, column } = positionOf(source)(offset);
      return {
        file,
        line,
        column,
        rule: RULE,
        message: `names ${String(mentions.length)} other workspaces (${describe(mentions)}). The workspace list and each package.json already declare them, so this copy goes stale. Point at the declaration instead of listing it.`,
      };
    }),
    Option.toArray,
  );

const othersIn = (doc: string, workspaces: readonly Workspace[]): readonly Workspace[] =>
  pipe(
    workspaces,
    Arr.filter((workspace) => !ownerOf(doc)(workspace)),
  );

const problemIn =
  (workspaces: readonly Workspace[]) =>
  (doc: string, file: string, source: string): readonly Problem[] => {
    const spans = textSpansIn(readGfm(source));
    const mentions = pipe(
      othersIn(doc, workspaces),
      Arr.flatMap((workspace) => Option.toArray(firstMention(source, spans, workspace))),
    );
    return problemFor(file, source, Arr.sort(mentions, byOffset));
  };

const namesOf = ({ directory, packageName, published }: WorkspaceProject): readonly string[] =>
  pipe(
    packageName,
    Option.filter(() => !published),
    Option.toArray,
    Arr.prepend(directory),
  );

const workspacesOf = Effect.fn(function* workspacesOf(root: string) {
  const projects = yield* workspaceProjects(root);
  return pipe(
    projects,
    Arr.map((project): Workspace => ({ directory: project.directory, names: namesOf(project) })),
  );
});

/** @internal */
export const checkDocsMirror = Effect.fn(function* checkDocsMirror(root: string) {
  const files = yield* RepositoryFiles;
  const workspaces = yield* workspacesOf(root);
  const listed = yield* files.listedFiles(root);
  const found = yield* Effect.forEach(
    pipe(
      listed,
      Arr.filter((name) => DOCS.has(baseName(name))),
    ),
    (doc) => {
      const file = files.join(root, doc);
      return files.readFile(file).pipe(
        Effect.map((source) =>
          Option.match(source, {
            onNone: () => [],
            onSome: (text) => problemIn(workspaces)(doc, file, text),
          }),
        ),
      );
    },
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
