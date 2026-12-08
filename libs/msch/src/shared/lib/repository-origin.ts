import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

/**
 * Reads the owner and name of a repository from its remote URL, over SSH or HTTPS.
 * @hime5 msch.repository-origin.origin
 */
const ORIGIN = /[:/](?<owner>[^/:]+)\/(?<name>[^/]+?)(?:\.git)?\/?$/u;

/**
 * The GitHub owner and name of a repository.
 * @internal
 */
export interface Origin {
  readonly owner: string;
  readonly name: string;
}

/**
 * Reads the owner and name from a remote URL.
 * @internal
 */
export const originOf = (url: string): Option.Option<Origin> =>
  pipe(
    Option.fromNullishOr(ORIGIN.exec(url)),
    Option.flatMap(({ groups }) => Option.fromNullishOr(groups)),
    Option.flatMap(({ owner, name }) =>
      Option.all({ owner: Option.fromNullishOr(owner), name: Option.fromNullishOr(name) }),
    ),
  );

/**
 * Reads the owner and name of a repository from its origin remote.
 * @internal
 */
export const repositoryOrigin = Effect.fn("repositoryOrigin")(function* repositoryOrigin(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const url = yield* files.originUrl(root);
  return pipe(url, Option.flatMap(originOf));
});

/**
 * Writes an origin as owner and name joined by a slash.
 * @internal
 */
export const slugOf = ({ owner, name }: Origin): string => `${owner}/${name}`;
