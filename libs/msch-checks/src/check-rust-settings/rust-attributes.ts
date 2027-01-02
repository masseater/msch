import { cachedPerFile } from "@r_masseater/msch-workspace/file-results";
import { rustFileIn } from "@r_masseater/msch-workspace/rust-file";
import { problemAtPosition, problemsCodec } from "@r_masseater/repo-kit/problem";
import type { describeFinding } from "@r_masseater/repo-kit/problem";
import { Array as Arr, Effect, Option, pipe } from "effect";
import { extname } from "pathe";

import { scannedFiles } from "#/ban-comments/index.ts";

type Problem = Parameters<typeof describeFinding>[0];
type RuleName = Parameters<typeof problemAtPosition>[0];

/** @hime5 msch.rust-attributes.rule */
const RULE: RuleName = "rust-lint-attribute";

/** @hime5 msch.rust-attributes.rust-extension */
const RUST_EXTENSION = ".rs";

const problemsIn = Effect.fn(function* problemsIn(file: string) {
  const parsed = yield* rustFileIn(file);
  return pipe(
    Option.toArray(parsed),
    Arr.flatMap(({ relaxations }) => relaxations),
    Arr.map(({ level, line, column }): Problem =>
      problemAtPosition(RULE)(
        file,
        { line, column },
        `${level} turns off a check of rustc or Clippy for this code. Delete the attribute and change the code until the check passes.`,
      ),
    ),
  );
});

/** @internal */
export const checkRustAttributes = Effect.fn(function* checkRustAttributes(root: string) {
  const listed = yield* scannedFiles(root);
  const sources = pipe(
    listed,
    Arr.filter(({ name }) => extname(name) === RUST_EXTENSION),
  );
  return yield* cachedPerFile({
    root,
    name: "rust-attributes",
    salt: [],
    codec: problemsCodec(),
  })(sources, ({ file }) => problemsIn(file));
});
