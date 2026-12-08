import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { versionOfTag } from "./released-versions.ts";

describe("versionOfTag", () => {
  it("reads the version at the end of a tag", () => {
    expect(versionOfTag("v1.7.12")).toStrictEqual(Option.some("1.7.12"));
    expect(versionOfTag("2.0.0-rc.9")).toStrictEqual(Option.some("2.0.0-rc.9"));
    expect(versionOfTag("steiger@0.10.0")).toStrictEqual(Option.some("0.10.0"));
  });

  it("ignores a tag without a version", () => {
    expect(versionOfTag("nightly")).toStrictEqual(Option.none());
  });
});
