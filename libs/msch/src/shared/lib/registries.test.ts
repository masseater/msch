import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { scopeOfName, withTrailingSlash } from "./registries.ts";

describe("scopeOfName", () => {
  it("returns the scope with its slash, and nothing for an unscoped name", () => {
    expect([scopeOfName("@example/tool"), scopeOfName("tool")]).toStrictEqual([
      Option.some("@example/"),
      Option.none(),
    ]);
  });
});

describe("withTrailingSlash", () => {
  it("ends a registry URL with exactly one slash", () => {
    expect([
      withTrailingSlash("https://registry.npmjs.org"),
      withTrailingSlash("https://registry.npmjs.org//"),
    ]).toStrictEqual(["https://registry.npmjs.org/", "https://registry.npmjs.org/"]);
  });
});
