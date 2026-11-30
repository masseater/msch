import { describe, expect, it } from "vite-plus/test";

import { publishFlags } from "./dependencies.ts";

describe("publishFlags", () => {
  it("publishes publicly with provenance to the public npm registry", () => {
    expect(publishFlags("https://registry.npmjs.org/")).toStrictEqual([
      "--provenance",
      "--access",
      "public",
      "--registry",
      "https://registry.npmjs.org/",
    ]);
  });

  it("publishes to a private registry without provenance or public access", () => {
    expect(publishFlags("https://npm.example.test/")).toStrictEqual([
      "--registry",
      "https://npm.example.test/",
    ]);
  });
});
