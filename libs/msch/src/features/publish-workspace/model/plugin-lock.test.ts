import { describe, expect, test } from "vite-plus/test";

import { agedFlags } from "./plugin-lock.ts";

describe("aged lock flags", () => {
  test("exempts the plugin's own scope and its direct dependencies", () => {
    expect(agedFlags({ name: "@owner/plugin", direct: ["@owner/lib", "native"] })).toStrictEqual([
      "--min-release-age=1",
      "--min-release-age-exclude=@owner/*",
      "--min-release-age-exclude=@owner/lib",
      "--min-release-age-exclude=native",
    ]);
  });

  test("exempts only the direct dependencies of an unscoped plugin", () => {
    expect(agedFlags({ name: "plugin", direct: ["native"] })).toStrictEqual([
      "--min-release-age=1",
      "--min-release-age-exclude=native",
    ]);
  });
});
