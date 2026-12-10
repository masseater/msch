import { Option, String as Str, pipe } from "effect";

/** @hime5 msch.registries.scope-separator */
const SCOPE_SEPARATOR = "/";

/** @hime5 msch.registries.public-registry */
export const PUBLIC_REGISTRY = "https://registry.npmjs.org/";

/** @hime5 msch.registries.install-registry */
export const INSTALL_REGISTRY = "https://npm.flatt.tech/";

/** @hime5 msch.registries.start */
const START = 0;

export const withTrailingSlash = (url: string): string => {
  let trimmed = url;
  while (Str.endsWith(SCOPE_SEPARATOR)(trimmed)) {
    trimmed = Str.slice(START, -SCOPE_SEPARATOR.length)(trimmed);
  }
  return `${trimmed}${SCOPE_SEPARATOR}`;
};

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
