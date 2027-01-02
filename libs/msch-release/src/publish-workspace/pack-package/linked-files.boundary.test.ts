import { layer } from "@effect/vitest";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Array as Arr, Effect, Layer, Path, String as Str, pipe } from "effect";
import { expect } from "vite-plus/test";

import { shipLinkedFiles } from "./linked-files.ts";
import { filesIn, repacked } from "./tarball.ts";

/** @hime5 msch.test.linked-files.skill */
const SKILL = `See [the source](../../src/a.ts#L3), [the guide](../../docs/a%20guide.md) and
[the site](https://example.com/src/b.ts), [a section](#section), [outside](../../../../b.md),
[missing](../../src/missing.ts) and [itself](./SKILL.md).
`;

/** @hime5 msch.test.linked-files.ships-what-documents-link */
const shipsWhatDocumentsLink = Effect.gen(function* shipsWhatDocumentsLink() {
  const path = yield* Path.Path;
  const workspace = yield* directoryWith({
    "package.json": "{}\n",
    "skills/a/SKILL.md": SKILL,
    "docs/a guide.md": "See [the next one](next.md).\n",
    "docs/next.md": "See [the guide](a%20guide.md).\n",
    "docs/unlinked.md": "Nothing links here.\n",
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": "export const b = 1;\n",
  });
  const temporary = yield* directoryWith({
    "packed/package/package.json": "{}\n",
    "packed/package/skills/a/SKILL.md": SKILL,
  });
  const tarball = path.join(temporary, "package.tgz");
  yield* repacked(tarball, path.join(temporary, "packed"));
  yield* shipLinkedFiles(workspace, tarball, temporary);
  const held = yield* filesIn(tarball);

  const files = pipe(
    held,
    Arr.filter((file) => Str.isNonEmpty(file) && !Str.endsWith("/")(file)),
    (found) => Arr.sort(found, Str.Order),
  );

  expect(files).toStrictEqual([
    "docs/a guide.md",
    "docs/next.md",
    "package.json",
    "skills/a/SKILL.md",
    "src/a.ts",
  ]);
});

layer(Layer.merge(fixtureLayer, nodeServicesLayer))("the documents of a package", (it) => {
  it.effect("take the files of the package that they link along", () => shipsWhatDocumentsLink);
});
