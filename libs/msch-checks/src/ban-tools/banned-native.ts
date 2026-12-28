import { launchesIn } from "@r_masseater/dravonel";
import { loadLanguage, readTree } from "@r_masseater/msch-workspace/tree-sitter";
import { baseName } from "@r_masseater/quinvaro";
import { DockerfileParser } from "dockerfile-ast";
import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { extname } from "pathe";

import { shellStatements } from "#/literal-strings/index.ts";

type Launch = ReturnType<typeof launchesIn>[number];
type SyntaxNode = Parameters<Parameters<typeof readTree>[0]["read"]>[0];

/** @hime5 msch.banned-sources.command-match */
export interface CommandMatch {
  readonly index: number;
  readonly command: string;
}

/** @hime5 msch.banned-sources.matcher */
export interface BannedMatcher {
  readonly isBannedProgram: (program: string) => boolean;
  readonly bannedLaunch: (launch: Launch) => Option.Option<string>;
  readonly isBannedAction: (uses: string) => boolean;
  readonly isBannedToolName: (tool: string) => boolean;
}

/** @hime5 msch.banned-native.start */
const START = 0;

/** @hime5 msch.banned-native.next */
const NEXT = 1;

/** @hime5 msch.banned-native.quote-width */
const QUOTE_WIDTH = 1;

/** @hime5 msch.banned-native.grammar-by-extension */
const GRAMMAR_BY_EXTENSION = new Map<string, string>([
  [".rs", "rust"],
  [".go", "go"],
  [".cs", "c-sharp"],
]);

/** @hime5 msch.banned-native.rust-callee */
const RUST_CALLEE = "Command::new";

/** @hime5 msch.banned-native.go-callees */
const GO_CALLEES = new Set(["exec.Command", "exec.CommandContext"]);

/** @hime5 msch.banned-native.cs-callees */
const CS_CALLEES = new Set(["Process.Start", "ProcessStartInfo"]);

const unquote = (raw: string): string => {
  if (
    raw.length >= QUOTE_WIDTH + QUOTE_WIDTH &&
    Str.startsWith('"')(raw) &&
    Str.endsWith('"')(raw)
  ) {
    return Str.slice(QUOTE_WIDTH, raw.length - QUOTE_WIDTH)(raw);
  }
  return raw;
};

const firstStringIn = (node: SyntaxNode): Option.Option<string> => {
  if (node.type === "string_literal") {
    return Option.some(unquote(node.text));
  }
  for (const child of node.namedChildren) {
    const found = pipe(Option.fromNullishOr(child), Option.flatMap(firstStringIn));
    if (Option.isSome(found)) {
      return found;
    }
  }
  return Option.none();
};

const csharpCalleeOf = (node: SyntaxNode): SyntaxNode | null => {
  if (node.type === "invocation_expression") {
    return node.childForFieldName("function");
  }
  return node.childForFieldName("type");
};

const isNativeSpawn = (extension: string, node: SyntaxNode): boolean => {
  if (extension === ".rs" && node.type === "call_expression") {
    const fn = node.childForFieldName("function");
    return Option.exists(Option.fromNullishOr(fn), (target) =>
      Str.endsWith(RUST_CALLEE)(target.text),
    );
  }
  if (extension === ".go" && node.type === "call_expression") {
    const fn = node.childForFieldName("function");
    return Option.exists(Option.fromNullishOr(fn), (target) => GO_CALLEES.has(target.text));
  }
  if (
    extension === ".cs" &&
    (node.type === "invocation_expression" || node.type === "object_creation_expression")
  ) {
    return Option.exists(Option.fromNullishOr(csharpCalleeOf(node)), (found) =>
      CS_CALLEES.has(found.text),
    );
  }
  return false;
};

const walkNative =
  (extension: string, matcher: BannedMatcher) =>
  (node: SyntaxNode): readonly CommandMatch[] => {
    const own: readonly CommandMatch[] = pipe(
      Option.liftPredicate(node, (current) => isNativeSpawn(extension, current)),
      Option.flatMap((current) => Option.fromNullishOr(current.childForFieldName("arguments"))),
      Option.flatMap(firstStringIn),
      Option.filter(matcher.isBannedProgram),
      Option.map((command): CommandMatch => ({ index: node.startIndex, command })),
      Option.toArray,
    );
    const nested = pipe(
      node.namedChildren,
      Arr.filter((child): child is SyntaxNode => Option.isSome(Option.fromNullishOr(child))),
      Arr.flatMap(walkNative(extension, matcher)),
    );
    return [...own, ...nested];
  };

export const isNativeFile = (name: string): boolean => GRAMMAR_BY_EXTENSION.has(extname(name));

export const nativeMatchesIn = (
  name: string,
  source: string,
  matcher: BannedMatcher,
): Effect.Effect<readonly CommandMatch[]> => {
  const extension = extname(name);
  const grammar = Option.fromUndefinedOr(GRAMMAR_BY_EXTENSION.get(extension));
  if (Option.isNone(grammar)) {
    return Effect.succeed([]);
  }
  return loadLanguage(grammar.value).pipe(
    Effect.map((language) =>
      Option.getOrElse(
        readTree({
          language,
          source,
          read: walkNative(extension, matcher),
        }),
        (): readonly CommandMatch[] => [],
      ),
    ),
    Effect.orElseSucceed((): readonly CommandMatch[] => []),
  );
};

export const shellLaunchMatches = (
  source: string,
  base: number,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    shellStatements(source),
    Arr.flatMap(({ pos, text: slice }) =>
      pipe(
        launchesIn(slice),
        Arr.flatMap((launch) =>
          pipe(
            matcher.bannedLaunch(launch),
            Option.map((command): CommandMatch => ({ index: base + pos, command })),
            Option.toArray,
          ),
        ),
      ),
    ),
  );

export const isContainerfile = (name: string): boolean => {
  const base = baseName(name);
  return Str.startsWith("Containerfile")(base) || Str.startsWith("Dockerfile")(base);
};

const lineOffsetOf = (source: string, lineStart: number): number => {
  let offset = START;
  for (const line of Arr.take(Str.split("\n")(source), lineStart)) {
    offset += line.length + NEXT;
  }
  return offset;
};

export const containerfileMatches = (
  source: string,
  matcher: BannedMatcher,
): readonly CommandMatch[] =>
  pipe(
    DockerfileParser.parse(source).getInstructions(),
    Arr.filter((instruction) => Str.toUpperCase(instruction.getKeyword()) === "RUN"),
    Arr.flatMap((instruction) =>
      pipe(
        Option.fromNullishOr(instruction.getArgumentsContent()),
        Option.match({
          onNone: (): readonly CommandMatch[] => [],
          onSome: (text) =>
            shellLaunchMatches(
              text,
              lineOffsetOf(source, instruction.getRange().start.line),
              matcher,
            ),
        }),
      ),
    ),
  );
