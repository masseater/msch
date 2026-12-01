import { Option, String as Str, pipe } from "effect";

const TRAILING_SLASH = /\/*$/u;
const SCOPE_SEPARATOR = "/";

export const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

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
