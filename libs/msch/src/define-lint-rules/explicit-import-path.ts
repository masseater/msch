import type { ParserServices, TypedContext } from "@r_masseater/oxlint-typed-rules";
import { baseName, parent } from "@r_masseater/quinvaro/path";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { ESTree, Rule, Visitor } from "vite-plus/lint/plugins";

import { typedRuleOf } from "./typed-rule.ts";

/** @hime5 msch.explicit-import-path.message-id */
const MESSAGE_ID = "spellOut";

/** @hime5 msch.explicit-import-path.message */
const MESSAGE =
  "`{{specifier}}` does not name a file. Write `{{fixed}}`: Node ESM and TypeScript nodenext resolve neither a missing extension nor a directory index, so spelling out the file works under every resolver.";

/** @hime5 msch.explicit-import-path.relative-prefixes */
const RELATIVE_PREFIXES: readonly string[] = ["./", "../"];

/** @hime5 msch.explicit-import-path.query-delimiter */
const QUERY_DELIMITER = "?";

/** @hime5 msch.explicit-import-path.path-separator */
const PATH_SEPARATOR = "/";

/** @hime5 msch.explicit-import-path.directory-names */
const DIRECTORY_NAMES: readonly string[] = [".", ".."];

/** @hime5 msch.explicit-import-path.index-prefix */
const INDEX = "index.";

/** @hime5 msch.explicit-import-path.default-quote */
const DEFAULT_QUOTE = '"';

/** @hime5 msch.explicit-import-path.first-character */
const FIRST = 0;

/** @hime5 msch.explicit-import-path.parts */
interface Parts {
  readonly path: string;
  readonly query: string;
}

const partsOf = (specifier: string): Parts =>
  Option.match(Str.indexOf(QUERY_DELIMITER)(specifier), {
    onNone: (): Parts => ({ path: specifier, query: "" }),
    onSome: (at): Parts => ({
      path: Str.slice(FIRST, at)(specifier),
      query: Str.slice(at)(specifier),
    }),
  });

const isRelativeSpecifier = (path: string): boolean =>
  Arr.contains(DIRECTORY_NAMES, path) ||
  pipe(
    RELATIVE_PREFIXES,
    Arr.some((prefix) => Str.startsWith(prefix)(path)),
  );

const withoutTrailingSeparators = (path: string): string => {
  let current = path;
  while (Str.endsWith(PATH_SEPARATOR)(current)) {
    current = Str.slice(FIRST, current.length - PATH_SEPARATOR.length)(current);
  }
  return current;
};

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

const resolvedFileOf = (
  services: ParserServices,
  source: ESTree.StringLiteral,
): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(services.getSymbolAtLocation(source)),
    Option.flatMap((symbol) => Arr.head(symbol.declarations)),
    Option.map((declaration) => declaration.getSourceFile().fileName),
  );

const fixedOf = (services: ParserServices, source: ESTree.StringLiteral): Option.Option<string> =>
  pipe(
    Option.some(partsOf(source.value)),
    Option.filter(({ path }) => isRelativeSpecifier(path)),
    Option.flatMap(({ path, query }) => {
      const stripped = withoutTrailingSeparators(path);
      return pipe(
        resolvedFileOf(services, source),
        Option.flatMap((resolved) => completionOf(resolved, stripped)),
        Option.map((completion) => `${stripped}${completion}${query}`),
      );
    }),
  );

const quoteOf = (source: ESTree.StringLiteral): string =>
  pipe(
    Option.fromNullishOr(source.raw),
    Option.flatMap(Str.charAt(FIRST)),
    Option.getOrElse(() => DEFAULT_QUOTE),
  );

const isStringLiteral = (node: ESTree.Node | null): node is ESTree.StringLiteral =>
  Predicate.isNotNull(node) && node.type === "Literal" && Predicate.isString(node.value);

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

/** @hime5 msch.explicit-import-path.rule */
export const explicitImportPath: Rule = typedRuleOf({
  meta: { type: "suggestion", fixable: "code", messages: { [MESSAGE_ID]: MESSAGE } },
  visitorOf,
});
