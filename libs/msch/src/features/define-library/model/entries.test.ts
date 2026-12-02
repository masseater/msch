import { describe, expect, it } from "vite-plus/test";

import { entriesOf } from "./entries.ts";

describe("entriesOf", () => {
  it("names the root export index and other exports by their subpath", () => {
    expect(
      entriesOf({
        exports: {
          ".": "./src/index.ts",
          "./mapped-import/mapper": "./src/mapper.ts",
          "./styles.css": "./src/styles.css",
          "./package.json": "./package.json",
        },
      }),
    ).toStrictEqual([
      { key: ".", name: "index", source: "src/index.ts" },
      { key: "./mapped-import/mapper", name: "mapped-import/mapper", source: "src/mapper.ts" },
    ]);
  });

  it("names later sources of a conditional export after their condition", () => {
    expect(
      entriesOf({
        exports: { "./kit": { browser: "./src/browser.ts", default: "./src/node.ts" } },
      }),
    ).toStrictEqual([
      { key: "./kit", name: "kit", source: "src/browser.ts" },
      { key: "./kit", name: "kit.default", source: "src/node.ts" },
    ]);
  });

  it("adds a bin whose source no export holds under the command name", () => {
    expect(
      entriesOf({
        exports: { ".": "./src/index.ts" },
        bin: { tool: "./bin/tool.ts", shared: "./src/index.ts" },
      }),
    ).toStrictEqual([
      { key: ".", name: "index", source: "src/index.ts" },
      { key: "tool", name: "tool", source: "bin/tool.ts" },
    ]);
  });
});
