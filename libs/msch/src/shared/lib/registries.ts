import { Option, String as Str, pipe } from "effect";

/**
 * Finds the slashes at the end of a URL.
 * @hime5 msch.registries.trailing-slash
 */
const TRAILING_SLASH = /\/*$/u;

/**
 * Separates the scope from the name of a package.
 * @hime5 msch.registries.scope-separator
 */
const SCOPE_SEPARATOR = "/";

/**
 * Public npm registry, where published versions are looked up.
 * @hime5 msch.registries.public-registry
 */
export const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

/**
 * Registry the repositories install packages through instead of npm directly.
 * @hime5 msch.registries.install-registry
 */
export const INSTALL_REGISTRY = "https://npm.flatt.tech/";

/** Ends a URL with exactly one slash, so paths can be appended. */
export const withTrailingSlash = (url: string): string =>
  `${Str.replace(TRAILING_SLASH, "")(url)}/`;

/** Reads the scope of a package name, including its slash. */
export const scopeOfName = (name: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(name, Str.startsWith("@")),
    Option.flatMap((scoped) =>
      pipe(
        Str.indexOf(SCOPE_SEPARATOR)(scoped),
        Option.map((end) => Str.takeLeft(scoped, end + SCOPE_SEPARATOR.length)),
      ),
    ),
  );
