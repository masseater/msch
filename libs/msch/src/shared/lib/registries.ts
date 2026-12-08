import { Option, String as Str, pipe } from "effect";

/** @hime5 msch.registries.trailing-slash Finds the slashes at the end of a URL. */
const TRAILING_SLASH = /\/*$/u;

/** @hime5 msch.registries.scope-separator Separates the scope from the name of a package. */
const SCOPE_SEPARATOR = "/";

/** @hime5 msch.registries.public-registry Public npm registry, where published versions are looked up. */
export const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

/** @hime5 msch.registries.install-registry Registry the repositories install packages through instead of npm directly. */
export const INSTALL_REGISTRY = "https://npm.flatt.tech/";

export const withTrailingSlash = (url: string): string =>
  `${Str.replace(TRAILING_SLASH, "")(url)}/`;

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
