import { baseName } from "@r_masseater/path-kit";
import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { Context, ESTree, Rule } from "vite-plus/lint/plugins";

/** Syntax an ecosystem file is written in, which decides the parsers that could read it by hand. */
type Format = "json" | "toml" | "typescript" | "yaml";

/** An ecosystem file recognized by name, with its syntax and the official reader to use for it. */
interface EcosystemFile {
  readonly name: RegExp;
  readonly format: Format;
  readonly reader: string;
}

/**
 * Package manager and toolchain files that have their own readers, such as the pnpm workspace and
 * lockfile, Cargo files, tsconfig and the Vite config.
 * @hime5 msch.ecosystem-readers.files
 */
const ECOSYSTEM_FILES: readonly EcosystemFile[] = [
  {
    name: /^pnpm-workspace\.yaml$/u,
    format: "yaml",
    reader:
      "readWorkspaceManifest, findWorkspaceProjects or updateWorkspaceManifest from @r_masseater/node-repo/kestrion/pnpm, which run the @pnpm readers",
  },
  {
    name: /^pnpm-lock\.yaml$/u,
    format: "yaml",
    reader:
      "readWantedLockfile, lockedPackageIds or lockedGraph from @r_masseater/node-repo/kestrion/pnpm, which run @pnpm/lockfile.fs",
  },
  { name: /^Cargo\.(?:toml|lock)$/u, format: "toml", reader: "cargo metadata" },
  {
    name: /^tsconfig(?:\.[\w-]+)?\.json$/u,
    format: "json",
    reader: "parse from tsconfck or the TypeScript compiler API",
  },
  {
    name: /^vite\.config\.[cm]?[jt]s$/u,
    format: "typescript",
    reader:
      "resolveConfigFromFile from vite-plus, or parse from vite-plus for a read that must not run the file",
  },
];

/**
 * Generic parser packages whose import shows that a file is being parsed by hand, by syntax.
 * @hime5 msch.ecosystem-readers.parser-modules
 */
const PARSER_MODULES: Readonly<Record<Format, readonly string[]>> = {
  json: ["jsonc-parser", "json5", "strip-json-comments"],
  toml: ["smol-toml", "@iarna/toml", "toml", "toml-eslint-parser"],
  typescript: ["typescript", "oxc-parser", "@babel/parser", "@typescript-eslint/parser", "acorn"],
  yaml: ["yaml", "js-yaml"],
};

/**
 * Built-in parse calls that show hand parsing for syntaxes without an import to look for.
 * @hime5 msch.ecosystem-readers.parser-calls
 */
const PARSER_CALLS: Readonly<Record<Format, Option.Option<RegExp>>> = {
  json: Option.some(/\b(?:JSON\.parse|parseJson)\b/u),
  toml: Option.none(),
  typescript: Option.none(),
  yaml: Option.none(),
};

/** Lists the module specifiers a file imports. */
const importedModules = (statements: readonly ESTree.Statement[]): readonly string[] =>
  pipe(
    statements,
    Arr.filter((statement) => statement.type === "ImportDeclaration"),
    Arr.map((declaration) => declaration.source.value),
  );

/** Finds the generic parser a file uses for a syntax, through its imports or its calls. */
const parserIn =
  (context: Context) =>
  (format: Format): Option.Option<string> => {
    const imported = importedModules(context.sourceCode.ast.body);
    const fromModule = pipe(
      Rec.get(PARSER_MODULES, format),
      Option.getOrElse((): readonly string[] => []),
      Arr.findFirst((module) => Arr.contains(imported, module)),
    );
    if (Option.isSome(fromModule)) {
      return fromModule;
    }
    return pipe(
      Rec.get(PARSER_CALLS, format),
      Option.flatten,
      Option.flatMap((pattern) => Option.fromNullishOr(pattern.exec(context.sourceCode.text))),
      Option.map(([call]) => call),
    );
  };

/**
 * Builds the report for a string naming an ecosystem file that the code parses by hand, pointing at
 * the official reader.
 */
const messageFor =
  (context: Context) =>
  (text: string): Option.Option<string> => {
    const name = baseName(text);
    return pipe(
      ECOSYSTEM_FILES,
      Arr.findFirst((entry) => entry.name.test(name)),
      Option.flatMap(({ format, reader }) =>
        pipe(
          parserIn(context)(format),
          Option.map(
            (parser) =>
              `${name} has an official reader: ${reader}. Read it with that instead of parsing it with ${parser}, so that the file means what its own tool says it means.`,
          ),
        ),
      ),
    );
  };

/**
 * Lint rule that reports code parsing package manager and toolchain files with generic parsers
 * instead of their official readers.
 * @hime5 msch.ecosystem-readers.rule
 */
export const ecosystemReaders: Rule = {
  meta: { type: "problem" },
  create: (context) => ({
    Literal: (node): void => {
      const message = pipe(
        Option.liftPredicate(node.value, (value) => typeof value === "string"),
        Option.flatMap(messageFor(context)),
      );
      if (Option.isSome(message)) {
        context.report({ node, message: message.value });
      }
    },
    TemplateElement: (node): void => {
      const message = messageFor(context)(node.value.raw);
      if (Option.isSome(message)) {
        context.report({ node, message: message.value });
      }
    },
  }),
};
