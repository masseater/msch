import { describe, expect, it } from "vite-plus/test";

import { newerVersions } from "./newer-versions.ts";

describe("newerVersions", () => {
  it("lists the stable versions after the reviewed one in order", () => {
    expect(
      newerVersions("1.7.12")(["1.8.0", "1.7.12", "1.7.11", "1.7.13", "2.0.0-rc.1"]),
    ).toStrictEqual(["1.7.13", "1.8.0"]);
  });

  it("includes prereleases only when the reviewed version is one", () => {
    expect(
      newerVersions("2.0.0-rc.9")(["2.0.0-rc.10", "2.0.0-rc.9", "2.0.0", "1.9.0"]),
    ).toStrictEqual(["2.0.0-rc.10", "2.0.0"]);
  });

  it("skips tags that are not versions", () => {
    expect(newerVersions("1.0.0")(["nightly", "1.0.1", "latest"])).toStrictEqual(["1.0.1"]);
  });
});
