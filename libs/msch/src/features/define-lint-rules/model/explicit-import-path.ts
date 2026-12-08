import type { ParserServices, TypedContext } from "@r_masseater/oxlint-typed-rules";
import { baseName, parent } from "@r_masseater/path-kit";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { typedRuleOf } from "./typed-rule.ts";

/**
 * Message id for a relative import that omits its file extension or index file.
 * @hime5 msch.explicit-import-path.message-id
 */
const MESSAGE_ID = "spellOut";

/**
 * Report text explaining that Node ESM and nodenext resolution need the full file path.
 * @hime5 msch.explicit-import-path.message
 */
const MESSAGE =
  "`{{specifier}}` does not name a file. Write `{{fixed}}`: Node ESM and TypeScript nodenext resolve neither a missing extension nor a directory index, so spelling out the file works under every resolver.";

/**
 * Recognizes a relative specifier starting with one or two dots.
 * @hime5 msch.explicit-import-path.relative-specifier
 */
const RELATIVE = /^\.{1,2}(?:\/|$)/u;

/**
 * Splits a specifier into its path and any query suffix.
 * @hime5 msch.explicit-import-path.specifier-parts
 */
const PARTS = /^(?<path>[^?]*)(?<query>.*)$/su;

/**
 * Finds trailing slashes to drop before completing a path.
 * @hime5 msch.explicit-import-path.trailing-separators
 */
const TRAILING_SEPARATORS = /\/+$/u;

/**
 * Specifier endings that name the current or parent directory.
 * @hime5 msch.explicit-import-path.directory-names
 */
const DIRECTORY_NAMES: readonly string[] = [".", ".."];

/**
 * File name prefix of a directory's index module.
 * @hime5 msch.explicit-import-path.index-prefix
 */
const INDEX = "index.";

/**
 * Quote used in the fix when the original quote cannot be read.
 * @hime5 msch.explicit-import-path.default-quote
 */
const DEFAULT_QUOTE = '"';

/**
 * Position of the opening quote in a raw string literal.
 * @hime5 msch.explicit-import-path.first-character
 */
const FIRST = 0;

/** A specifier split into its path and query suffix. */
interface Parts {
  readonly path: string;
  readonly query: string;
}

/** Splits a specifier into path and query. */
const partsOf = (specifier: string): Option.Option<Parts> =>
  pipe(
    Str.match(PARTS)(specifier),
    Option.flatMap((matched) => Option.fromNullishOr(matched.groups)),
    Option.map((groups) => ({ path: groups["path"] ?? "", query: groups["query"] ?? "" })),
  );

/** Works out what to append to a written path so it names the resolved file exactly. */
const completionOf = (resolved: string, path: string): Option.Option<string> => {
  const file = baseName(resolved);
  const name = baseName(path);
  const index = Str.startsWith(INDEX)(file);
  if (Arr.contains(DIRECTORY_NAMES, name)) {
    return Option.liftPredicate(`/${file}`, () => index);
  }
  if (Str.startsWith(`${name}.`)(file)) {
    return Option.some(Str.slice(name.length)(file));
  }
  return Option.liftPredicate(`/${file}`, () => index && baseName(parent(resolved)) === name);
};

/** Asks the type checker which file a specifier resolves to. */
const resolvedFileOf = (
  services: ParserServices,
  source: ESTree.StringLiteral,
): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(services.getSymbolAtLocation(source)),
    Option.flatMap((symbol) => Arr.head(symbol.declarations)),
    Option.map((declaration) => declaration.getSourceFile().fileName),
  );

/**
 * Gives the fully spelled-out form of a relative specifier, when it differs from what is written.
 */
const fixedOf = (services: ParserServices, source: ESTree.StringLiteral): Option.Option<string> =>
  pipe(
    partsOf(source.value),
    Option.filter(({ path }) => RELATIVE.test(path)),
    Option.flatMap(({ path, query }) =>
      pipe(
        resolvedFileOf(services, source),
        Option.flatMap((resolved) =>
          completionOf(resolved, Str.replace(TRAILING_SEPARATORS, "")(path)),
        ),
        Option.map(
          (completion) => `${Str.replace(TRAILING_SEPARATORS, "")(path)}${completion}${query}`,
        ),
      ),
    ),
  );

/** Reads the quote character a literal was written with. */
const quoteOf = (source: ESTree.StringLiteral): string =>
  pipe(
    Option.fromNullishOr(source.raw),
    Option.flatMap(Str.charAt(FIRST)),
    Option.getOrElse(() => DEFAULT_QUOTE),
  );

/** Narrows a node to a string literal. */
const isStringLiteral = (node: ESTree.Node | null): node is ESTree.StringLiteral =>
  Predicate.isNotNull(node) && node.type === "Literal" && Predicate.isString(node.value);

/** Checks the source of every import, re-export and dynamic import. */
const visitorOf = (context: TypedContext, services: ParserServices): Visitor => {
  const check = (source: ESTree.Node | null): void => {
    if (!isStringLiteral(source)) {
      return;
    }
    const fixed = fixedOf(services, source);
    if (Option.isSome(fixed)) {
      context.report({
        node: source,
        messageId: MESSAGE_ID,
        data: { specifier: source.value, fixed: fixed.value },
        fix: (fixer) =>
          fixer.replaceText(source, `${quoteOf(source)}${fixed.value}${quoteOf(source)}`),
      });
    }
  };
  return {
    ImportDeclaration: (node): void => {
      check(node.source);
    },
    ExportAllDeclaration: (node): void => {
      check(node.source);
    },
    ExportNamedDeclaration: (node): void => {
      check(node.source);
    },
    ImportExpression: (node): void => {
      check(node.source);
    },
  };
};

/**
 * Lint rule that rewrites relative imports to name the file they resolve to, with extension and
 * index.
 * @hime5 msch.explicit-import-path.rule
 */
export const explicitImportPath: Rule = typedRuleOf({
  meta: { type: "suggestion", fixable: "code", messages: { [MESSAGE_ID]: MESSAGE } },
  visitorOf,
});
