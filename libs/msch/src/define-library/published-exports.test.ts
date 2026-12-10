import { String as Str } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { exportsFor } from "./published-exports.ts";
import type { Publishing } from "./published-exports.ts";

/** @hime5 msch.test.published-exports.start */
const START = 0;

/** @hime5 msch.test.published-exports.ts-extension */
const TS_EXTENSION = ".ts";

/** @hime5 msch.test.published-exports.publishing */
const publishing: Publishing = {
  built: (target) => {
    const inDist = Str.replace("./src/", "./dist/")(target);
    if (Str.endsWith(TS_EXTENSION)(inDist)) {
      return `${Str.slice(START, -TS_EXTENSION.length)(inDist)}.mjs`;
    }
    return inDist;
  },
  shipped: (target) => target === "./package.json" || Str.startsWith("./src/assets/")(target),
};

/** @hime5 msch.test.published-exports.written-exports */
const written = {
  ".": "./src/index.ts",
  "./vite": { types: "./src/vite.ts" },
  "./styles.css": "./src/assets/styles.css",
  "./native/*": "./native/*",
  "./package.json": "./package.json",
};

describe("exportsFor", () => {
  it("keeps the generated exports when package.json writes no export map", () => {
    expect(
      exportsFor({
        generated: { ".": "./dist/index.mjs" },
        written: "./src/index.ts",
        isPublish: true,
        publishing,
      }),
    ).toStrictEqual({ ".": "./dist/index.mjs" });
  });

  it("keeps the written source exports outside publishing", () => {
    expect(exportsFor({ generated: {}, written, isPublish: false, publishing })).toStrictEqual(
      written,
    );
  });

  it("points sources at built files and drops targets the package does not ship", () => {
    expect(exportsFor({ generated: {}, written, isPublish: true, publishing })).toStrictEqual({
      ".": "./dist/index.mjs",
      "./vite": { types: "./dist/vite.d.mts" },
      "./styles.css": "./src/assets/styles.css",
      "./package.json": "./package.json",
    });
  });
});
