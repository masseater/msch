import { githubToken } from "@r_masseater/msch-workspace/lookup";
import { run } from "@r_masseater/node-repo/process";
import { Effect, Option, pipe } from "effect";

import { ROOT } from "#/publish-workspace/release-package.ts";

/** @hime5 msch.old-files.auth-header */
const AUTH_HEADER = "http.https://github.com/.extraheader";

/** @hime5 msch.old-files.auth-env */
type AuthEnv = Readonly<Record<string, string>>;

const authEnv = (token: string): AuthEnv => {
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: AUTH_HEADER,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
};

/** @internal */
export const gitWithToken = Effect.fn(function* gitWithToken(args: readonly string[]) {
  const token = yield* githubToken;
  const env = pipe(
    token,
    Option.map(authEnv),
    Option.getOrElse((): AuthEnv => ({})),
  );
  return yield* run("git", args, { env });
});

/** @internal */
export const blobAt = Effect.fn(function* blobAt(
  revision: string,
  file: string,
  root: string = ROOT,
) {
  const object = `${revision}:${file}`;
  return yield* run("git", ["-C", root, "rev-parse", "--quiet", "--verify", object]).pipe(
    Effect.option,
  );
});

/** @internal */
export const blobText = (blob: string, root: string = ROOT): ReturnType<typeof gitWithToken> =>
  gitWithToken(["-C", root, "cat-file", "blob", blob]);

/** @internal */
export const textAt = Effect.fn(function* textAt(
  revision: string,
  file: string,
  root: string = ROOT,
) {
  const blob = yield* blobAt(revision, file, root);
  return yield* pipe(
    blob,
    Option.map((id) => blobText(id, root)),
    Effect.transposeOption,
  );
});
