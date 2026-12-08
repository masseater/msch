import { describe, expect, it } from "vite-plus/test";

import { PUBLISH_FLAGS } from "./dependencies.ts";

describe("PUBLISH_FLAGS", () => {
  it("publishes publicly with provenance to the public npm registry", () => {
    expect(PUBLISH_FLAGS).toStrictEqual([
      "--provenance",
      "--access",
      "public",
      "--registry",
      "https://registry.npmjs.org/",
    ]);
  });
});
