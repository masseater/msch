import { RepositoryFiles } from "@r_masseater/repo-kit/repository-files";
import { Effect, Option, pipe } from "effect";

/** @hime5 msch.repository-origin.origin Reads the owner and name of a repository from its remote URL, over SSH or HTTPS. */
const ORIGIN = /[:/](?<owner>[^/:]+)\/(?<name>[^/]+?)(?:\.git)?\/?$/u;

/** @internal */
export interface Origin {
  readonly owner: string;
  readonly name: string;
}

/** @internal */
export const originOf = (url: string): Option.Option<Origin> =>
  pipe(
    Option.fromNullishOr(ORIGIN.exec(url)),
    Option.flatMap(({ groups }) => Option.fromNullishOr(groups)),
    Option.flatMap(({ owner, name }) =>
      Option.all({ owner: Option.fromNullishOr(owner), name: Option.fromNullishOr(name) }),
    ),
  );

/** @internal */
export const repositoryOrigin = Effect.fn("repositoryOrigin")(function* repositoryOrigin(
  root: string,
) {
  const files = yield* RepositoryFiles;
  const url = yield* files.originUrl(root);
  return pipe(url, Option.flatMap(originOf));
});

/** @internal */
export const slugOf = ({ owner, name }: Origin): string => `${owner}/${name}`;
