import { MARKDOWN_EXTENSION } from "@r_masseater/glossary";
import { shippedBy } from "@r_masseater/msch-workspace/files-field";
import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import type { workspaceProjects } from "@r_masseater/msch-workspace/workspace";
import type { describeFinding, problemAtPosition } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, String as Str, pipe } from "effect";

type WorkspaceProject = Effect.Success<ReturnType<typeof workspaceProjects>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.published-skill-links.rule */
const RULE: RuleName = "published-skills";

/** @hime5 msch.published-skill-links.link-node-types */
const LINK_NODE_TYPES = new Set(["link", "image", "definition"]);

/** @hime5 msch.published-skill-links.first-line */
const FIRST_LINE = 1;

/** @hime5 msch.published-skill-links.first-column */
const FIRST_COLUMN = 1;

/** @hime5 msch.published-skill-links.fragment */
const FRAGMENT = "#";

/** @hime5 msch.published-skill-links.parent */
const PARENT = "..";

/** @hime5 msch.published-skill-links.link-target */
interface LinkTarget {
  readonly url: string;
  readonly line: number;
  readonly column: number;
}

/** @hime5 msch.published-skill-links.check-context */
interface CheckContext {
  readonly directory: string;
  readonly isShipped: (target: string) => boolean;
}

const numberAt = (object: Readonly<Record<string, unknown>>, key: string): Option.Option<number> =>
  Option.liftPredicate(object[key], Predicate.isNumber);

const positionOfNode = (
  node: Readonly<Record<string, unknown>>,
): { readonly line: number; readonly column: number } => {
  const position = Option.liftPredicate(node["position"], Predicate.isReadonlyObject);
  const start = pipe(
    position,
    Option.flatMap((pos) => Option.liftPredicate(pos["start"], Predicate.isReadonlyObject)),
  );
  const line = pipe(
    start,
    Option.flatMap((point) => numberAt(point, "line")),
    Option.getOrElse(() => FIRST_LINE),
  );
  const column = pipe(
    start,
    Option.flatMap((point) => numberAt(point, "column")),
    Option.getOrElse(() => FIRST_COLUMN),
  );
  return { line, column };
};

const linkTargetOf = (node: Readonly<Record<string, unknown>>): Option.Option<LinkTarget> => {
  const { type, url } = node;
  if (!Predicate.isString(type) || !LINK_NODE_TYPES.has(type) || !Predicate.isString(url)) {
    return Option.none();
  }
  return Option.some({ url, ...positionOfNode(node) });
};

const linkTargetsIn = (node: unknown): readonly LinkTarget[] => {
  if (!Predicate.isReadonlyObject(node)) {
    return [];
  }
  const own = Option.toArray(linkTargetOf(node));
  const { children } = node;
  if (!Arr.isArray(children)) {
    return own;
  }
  return [...own, ...pipe(children, Arr.flatMap(linkTargetsIn))];
};

const relativeDestinationOf = (url: string): Option.Option<string> => {
  const withoutFragment = Arr.headNonEmpty(Str.split(FRAGMENT)(url));
  const withoutQuery = Arr.headNonEmpty(Str.split("?")(withoutFragment));
  if (Str.isEmpty(withoutQuery) || URL.canParse(withoutQuery)) {
    return Option.none();
  }
  return Option.some(withoutQuery);
};

const problemAtLink = (file: string, link: LinkTarget, message: string): Option.Option<Problem> =>
  Option.some({ file, line: link.line, column: link.column, rule: RULE, message });

/** @hime5 msch.published-skill-links.destination-check */
interface DestinationCheck {
  readonly context: CheckContext;
  readonly file: string;
  readonly link: LinkTarget;
  readonly destination: string;
}

const isOutsidePackage = (relativeToPackage: string): boolean =>
  relativeToPackage === PARENT || Str.startsWith(`${PARENT}/`)(relativeToPackage);

const destinationProblem = Effect.fn(function* destinationProblem({
  context,
  file,
  link,
  destination,
}: DestinationCheck) {
  const files = yield* RepositoryFiles;
  const resolved = files.resolve(file, PARENT, destination);
  const relativeToPackage = files.relative(context.directory, resolved);
  if (isOutsidePackage(relativeToPackage) || !context.isShipped(relativeToPackage)) {
    return problemAtLink(
      file,
      link,
      `links ${link.url}, which is not shipped in package.json files. Ship the target or remove the link.`,
    );
  }
  if (!(yield* files.exists(resolved))) {
    return problemAtLink(
      file,
      link,
      `links ${link.url}, which does not exist. Fix the link or add the file.`,
    );
  }
  return Option.none<Problem>();
});

const targetProblem = Effect.fn(function* targetProblem(
  context: CheckContext,
  file: string,
  link: LinkTarget,
) {
  return yield* Option.match(relativeDestinationOf(link.url), {
    onNone: () => Effect.succeed(Option.none<Problem>()),
    onSome: (destination) => destinationProblem({ context, file, link, destination }),
  });
});

const fileLinkProblems = Effect.fn(function* fileLinkProblems(context: CheckContext, file: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  if (Option.isNone(text)) {
    return [];
  }
  const links = linkTargetsIn(readGfm(text.value));
  const checked = yield* Effect.forEach(links, (link) => targetProblem(context, file, link), {
    concurrency: 1,
  });
  return Arr.getSomes(checked);
});

export const skillFileLinkProblems = Effect.fn(function* skillFileLinkProblems(
  project: WorkspaceProject,
  directory: string,
  skillFiles: readonly string[],
) {
  const context: CheckContext = {
    directory,
    isShipped: shippedBy(Option.getOrUndefined(project.files)),
  };
  const markdownFiles = pipe(skillFiles, Arr.filter(Str.endsWith(MARKDOWN_EXTENSION)));
  const found = yield* Effect.forEach(markdownFiles, (file) => fileLinkProblems(context, file), {
    concurrency: 1,
  });
  return Arr.flatten(found);
});
