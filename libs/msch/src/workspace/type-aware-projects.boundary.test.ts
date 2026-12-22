import { layer } from "@effect/vitest";
import { directoryWith, fixtureLayer } from "@r_masseater/repo-kit/repository-fixtures";
import { Effect } from "effect";
import { expect } from "vite-plus/test";

import { typeAwareProjects } from "./type-aware-projects.ts";

/** @hime5 msch.test.type-aware-projects.directories */
const DIRECTORIES = ["libs/mapped", "libs/plain", "libs/untyped"];

/** @hime5 msch.test.type-aware-projects.leaves-mapped-out */
const leavesMappedOut = Effect.gen(function* leavesMappedOut() {
  const root = yield* directoryWith({
    "tsconfig.json": `{ "compilerOptions": {} }\n`,
    "libs/mapped/tsconfig.json": `{\n  // own format\n  "contentMappers": [{ "package": "mapper", "extensions": [".own"] }],\n}\n`,
    "libs/plain/tsconfig.json": `{ "extends": "../../tsconfig.json" }\n`,
  });
  const found = yield* typeAwareProjects(root, DIRECTORIES);

  expect(found).toStrictEqual([
    { typeAware: { projects: ["tsconfig.json", "libs/plain/tsconfig.json"] } },
  ]);
});

/** @hime5 msch.test.type-aware-projects.names-nothing */
const namesNothing = Effect.gen(function* namesNothing() {
  const root = yield* directoryWith({
    "tsconfig.json": `{ "compilerOptions": {} }\n`,
    "libs/plain/tsconfig.json": `{ "extends": "../../tsconfig.json" }\n`,
  });
  const found = yield* typeAwareProjects(root, DIRECTORIES);

  expect(found).toStrictEqual([]);
});

layer(fixtureLayer)("typeAwareProjects", (it) => {
  it.effect(
    "leaves out the projects whose files a content mapper turns into TypeScript",
    () => leavesMappedOut,
  );

  it.effect("names no project when every project is plain TypeScript", () => namesNothing);
});
