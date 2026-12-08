import { Option } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { bumpOf, nextVersion, strongestOf } from "./bump.ts";

describe("bumpOf", () => {
  test("reads the bump from a Conventional Commit", () => {
    expect(bumpOf("feat(msch): add a check (#1)")).toBe("minor");
    expect(bumpOf("fix(msch,mdlct): read the base")).toBe("patch");
    expect(bumpOf("feat(msch)!: drop consumers")).toBe("major");
    expect(bumpOf("refactor: split\n\nBREAKING CHANGE: the entry moved")).toBe("major");
    expect(bumpOf("Update everything")).toBe("patch");
  });
});

describe("strongestOf", () => {
  test("takes the largest bump", () => {
    expect(strongestOf(["patch", "minor", "patch"])).toStrictEqual(Option.some("minor"));
    expect(strongestOf([])).toStrictEqual(Option.none());
  });
});

describe("nextVersion", () => {
  test("raises the part the bump names", () => {
    expect(nextVersion("1.2.3", "patch")).toStrictEqual(Option.some("1.2.4"));
    expect(nextVersion("1.2.3", "minor")).toStrictEqual(Option.some("1.3.0"));
    expect(nextVersion("1.2.3", "major")).toStrictEqual(Option.some("2.0.0"));
  });

  test("keeps a breaking change of 0.x in the minor version", () => {
    expect(nextVersion("0.160.2", "major")).toStrictEqual(Option.some("0.161.0"));
  });

  test("leaves a prerelease and an invalid version alone", () => {
    expect(nextVersion("1.0.0-beta.1", "patch")).toStrictEqual(Option.none());
    expect(nextVersion("next", "patch")).toStrictEqual(Option.none());
  });
});
