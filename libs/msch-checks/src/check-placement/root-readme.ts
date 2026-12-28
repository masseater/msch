import { SELF_NAME } from "@r_masseater/msch-vocabulary";
import { readGfm } from "@r_masseater/msch-workspace/gfm-markdown";
import { positionOf } from "@r_masseater/msch-workspace/text-position";
import { namedWorkspaces, patternOf } from "@r_masseater/msch-workspace/workspace";
import { baseName, withoutPrefix } from "@r_masseater/quinvaro";
import { problemAtPosition } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Array as Arr, Effect, Option, Predicate, Schema, String as Str, pipe } from "effect";

type NamedWorkspace = Effect.Success<ReturnType<typeof namedWorkspaces>>[number];

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.root-readme.rule */
const RULE: RuleName = "root-readme";

/** @hime5 msch.root-readme.read-concurrency */
const READ_CONCURRENCY = 16;

/** @hime5 msch.root-readme.start */
const START = 0;

/** @hime5 msch.root-readme.marketplace */
const MARKETPLACE = ".claude-plugin/marketplace.json";

/** @hime5 msch.root-readme.relative */
const RELATIVE = "./";

type Tree = ReturnType<typeof readGfm>;

/** @hime5 msch.root-readme.markdown-node */
type MarkdownNode = Tree | Tree["children"][number];

/** @hime5 msch.root-readme.span */
type Span = readonly [start: number, end: number];

/** @hime5 msch.root-readme.root-agent-docs */
const ROOT_AGENT_DOCS = new Set(["agents.md", "claude.md"]);

const isRootDoc = (name: string): boolean => {
  if (Str.includes("/")(name)) {
    return false;
  }
  const lower = Str.toLowerCase(name);
  return lower === "readme" || Str.startsWith("readme.")(lower) || ROOT_AGENT_DOCS.has(lower);
};

const stripRelative = withoutPrefix(RELATIVE);

/** @hime5 msch.root-readme.marketplace-plugin */
const MarketplacePlugin = Schema.Struct({
  name: Schema.optional(Schema.String),
  source: Schema.Unknown,
});

/** @hime5 msch.root-readme.marketplace-schema */
const Marketplace = Schema.fromJsonString(
  Schema.Struct({ plugins: Schema.Array(MarketplacePlugin) }),
);

/** @hime5 msch.root-readme.plugins */
interface Plugins {
  readonly directories: readonly string[];
  readonly names: readonly string[];
}

/** @hime5 msch.root-readme.no-plugins */
const NO_PLUGINS: Plugins = { directories: [], names: [] };

const isCheckPolicy = ({ packageName }: NamedWorkspace): boolean =>
  Option.contains(packageName, SELF_NAME);

const messageFor = (directory: string): string =>
  `names the workspace ${directory}. The root README, AGENTS.md and CLAUDE.md describe the repository as a whole. Write what belongs to the workspace in ${directory}/README.md, or for agents in ${directory}/AGENTS.md.`;

const pluginsOf = (plugins: readonly (typeof MarketplacePlugin.Type)[]): Plugins => {
  const directories = pipe(
    plugins,
    Arr.map(({ source }) => source),
    Arr.filter(Predicate.isString),
    Arr.map(stripRelative),
  );
  const segments = pipe(directories, Arr.map(baseName));
  const names = pipe(
    plugins,
    Arr.map(({ name }) => name),
    Arr.filter(Predicate.isString),
    Arr.appendAll(segments),
    Arr.dedupe,
  );
  return { directories, names };
};

const marketplacePlugins = Effect.fn(function* marketplacePlugins(root: string) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(files.join(root, MARKETPLACE));
  return pipe(
    text,
    Option.flatMap(Schema.decodeOption(Marketplace)),
    Option.map(({ plugins }) => pluginsOf(plugins)),
    Option.getOrElse(() => NO_PLUGINS),
  );
});

const isPluginName =
  (plugins: Plugins) =>
  (name: string): boolean =>
    Arr.contains(plugins.names, name);

const ownNames = (plugins: Plugins, names: readonly string[]): readonly string[] => {
  const ownName = Predicate.not(isPluginName(plugins));
  return pipe(names, Arr.filter(ownName));
};

const isNamedByPathOnly =
  (plugins: Plugins) =>
  ({ directory, published }: NamedWorkspace): boolean =>
    published || Arr.contains(plugins.directories, directory);

const patternFor =
  (plugins: Plugins) =>
  (workspace: NamedWorkspace): RegExp =>
    Option.some(workspace).pipe(
      Option.filter(isNamedByPathOnly(plugins)),
      Option.match({
        onNone: () => ownNames(plugins, workspace.names),
        onSome: ({ directory }) => [directory],
      }),
      patternOf,
    );

const spanOf = (node: MarkdownNode): Option.Option<Span> =>
  pipe(
    Option.fromNullishOr(node.position),
    Option.flatMap(({ start, end }) =>
      Option.all([Option.fromNullishOr(start.offset), Option.fromNullishOr(end.offset)]),
    ),
  );

const spansOf = (nodes: readonly MarkdownNode[]): readonly Span[] =>
  pipe(nodes, Arr.map(spanOf), Arr.getSomes);

const childrenOf = (node: MarkdownNode): readonly MarkdownNode[] => {
  if ("children" in node) {
    return node.children;
  }
  return [];
};

const textOf = (node: MarkdownNode): Option.Option<string> => {
  if (node.type === "text") {
    return Option.some(node.value);
  }
  return Option.none();
};

const isAutolink = (link: Extract<MarkdownNode, { type: "link" }>): boolean => {
  const showsUrl = (child: MarkdownNode): boolean =>
    pipe(
      textOf(child),
      Option.exists(
        (text) =>
          Str.isNonEmpty(text) && (Str.endsWith(link.url)(text) || Str.endsWith(text)(link.url)),
      ),
    );
  return Arr.isReadonlyArrayNonEmpty(link.children) && pipe(link.children, Arr.every(showsUrl));
};

const gapsIn = ([start, end]: Span, inner: readonly Span[]): readonly Span[] => {
  const starts = pipe(
    inner,
    Arr.map(([, to]) => to),
    Arr.prepend(start),
  );
  const ends = pipe(
    inner,
    Arr.map(([from]) => from),
    Arr.append(end),
  );
  return Arr.zip(starts, ends);
};

const imageUrlSpans = (
  node: Extract<MarkdownNode, { type: "image" }>,
  whole: readonly Span[],
): readonly Span[] => {
  const { alt } = node;
  if (!Predicate.isString(alt) || Str.isEmpty(alt)) {
    return whole;
  }
  return pipe(
    whole,
    Arr.flatMap((span) => {
      const altStart = span[START] + "![".length;
      return gapsIn(span, [[altStart, altStart + alt.length]]);
    }),
  );
};

const linkUrlSpans = (
  node: Extract<MarkdownNode, { type: "link" }>,
  whole: readonly Span[],
): readonly Span[] => {
  if (isAutolink(node)) {
    return whole;
  }
  const inner = spansOf(node.children);
  return pipe(
    whole,
    Arr.flatMap((span) => gapsIn(span, inner)),
  );
};

const ownUrlSpans = (node: MarkdownNode): readonly Span[] => {
  const whole = pipe(spanOf(node), Option.toArray);
  if (node.type === "image") {
    return imageUrlSpans(node, whole);
  }
  if (node.type === "definition" || node.type === "html" || node.type === "yaml") {
    return whole;
  }
  if (node.type === "link") {
    return linkUrlSpans(node, whole);
  }
  return [];
};

const urlSpansOf = (node: MarkdownNode): readonly Span[] =>
  Arr.appendAll(ownUrlSpans(node), pipe(childrenOf(node), Arr.flatMap(urlSpansOf)));

const isInside =
  (spans: readonly Span[]) =>
  (offset: number): boolean =>
    pipe(
      spans,
      Arr.some(([start, end]) => start <= offset && offset < end),
    );

const problemsIn =
  (file: string, source: string, plugins: Plugins) =>
  (workspace: NamedWorkspace): readonly Problem[] => {
    const message = messageFor(workspace.directory);
    const at = positionOf(source);
    const pattern = patternFor(plugins)(workspace);
    const inUrl = isInside(urlSpansOf(readGfm(source)));
    return pipe(
      Arr.fromIterable(Str.matchAll(pattern)(source)),
      Arr.map((found) => found.index ?? START),
      Arr.filter(Predicate.not(inUrl)),
      Arr.map((offset) => problemAtPosition(RULE)(file, at(offset), message)),
    );
  };

const problemsInReadme = Effect.fn(function* problemsInReadme(
  file: string,
  workspaces: readonly NamedWorkspace[],
  plugins: Plugins,
) {
  const files = yield* RepositoryFiles;
  const text = yield* files.readFile(file);
  return pipe(
    text,
    Option.match({
      onNone: (): readonly Problem[] => [],
      onSome: (source) => pipe(workspaces, Arr.flatMap(problemsIn(file, source, plugins))),
    }),
  );
});

/** @internal */
export const checkRootReadme = Effect.fn(function* checkRootReadme(root: string) {
  const files = yield* RepositoryFiles;
  const names = yield* files.listedFiles(root);
  const readmes = pipe(names, Arr.filter(isRootDoc));
  const named = yield* namedWorkspaces(root);
  const workspaces = pipe(
    named,
    Arr.filter((workspace) => !isCheckPolicy(workspace)),
  );
  const plugins = yield* marketplacePlugins(root);
  const found = yield* Effect.forEach(
    readmes,
    (name) => problemsInReadme(files.join(root, name), workspaces, plugins),
    { concurrency: READ_CONCURRENCY },
  );
  return Arr.flatten(found);
});
