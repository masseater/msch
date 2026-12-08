import { Option } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { originOf } from "./repository-origin.ts";

describe("originOf", () => {
  it("reads the owner and the name from every form of a remote URL", () => {
    const expected = Option.some({ owner: "example-org", name: "tools" });

    expect([
      originOf("https://github.com/example-org/tools"),
      originOf("https://github.com/example-org/tools.git"),
      originOf("git@github.com:example-org/tools.git"),
      originOf("http://proxy@127.0.0.1:8080/git/example-org/tools"),
    ]).toStrictEqual([expected, expected, expected, expected]);
  });

  it("reads nothing from a URL without an owner", () => {
    expect(originOf("tools")).toStrictEqual(Option.none());
  });
});
