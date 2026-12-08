import { Array as Arr } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { withCrateVersion, withLockedVersion } from "./crate-versions.ts";
import { describeRaises } from "./propose.ts";
import { isShipped, shippedMessages, withVersion } from "./release-changes.ts";

const record = (message: string, files: readonly string[]): string =>
  `\u001E${message}\n\u001F\n\n${Arr.join(files, "\n")}\n`;

describe("shippedMessages", () => {
  test("keeps the commits that changed a shipped file under the paths", () => {
    const log = [
      record("feat(msch): add a check", ["libs/msch/src/a.ts"]),
      record("test(msch): cover it", ["libs/msch/src/a.test.ts"]),
      record("docs: guide", ["libs/msch/AGENTS.md", "libs/msch-extra/src/a.ts"]),
      record("fix(shared): bundled part", ["libs/shared/src/b.ts"]),
    ];

    expect(shippedMessages(Arr.join(log, ""), ["libs/msch", "libs/shared"])).toStrictEqual([
      "feat(msch): add a check",
      "fix(shared): bundled part",
    ]);
  });
});

describe("isShipped", () => {
  test("leaves out a package that only a test fixture holds", () => {
    expect(isShipped("libs/mdlct/fixtures/intent/input/package.json")).toBe(false);
    expect(isShipped("libs/mdlct/package.json")).toBe(true);
  });
});

describe("withVersion", () => {
  test("sets only the version field", () => {
    expect(
      withVersion('{\n  "name": "a",\n  "version": "0.1.0",\n  "x": "0.1.0"\n}\n', "0.2.0"),
    ).toBe('{\n  "name": "a",\n  "version": "0.2.0",\n  "x": "0.1.0"\n}\n');
  });
});

describe("describeRaises", () => {
  test("lists each raise", () => {
    expect(
      describeRaises([
        {
          name: "a",
          directory: "libs/a",
          from: "0.1.0",
          to: "0.2.0",
          manifest: { path: "libs/a/package.json", text: "" },
        },
      ]),
    ).toBe("- a: 0.1.0 → 0.2.0");
  });
});

describe("withCrateVersion", () => {
  test("moves the crate version and nothing else", () => {
    expect(
      withCrateVersion(
        '[package]\nname = "a"\nversion = "0.1.0"\n\n[dependencies]\nb = "0.1.0"\n',
        { from: "0.1.0", to: "0.2.0" },
      ),
    ).toBe('[package]\nname = "a"\nversion = "0.2.0"\n\n[dependencies]\nb = "0.1.0"\n');
  });
});

describe("withLockedVersion", () => {
  test("moves the lock entry of the crate", () => {
    expect(
      withLockedVersion(
        '[[package]]\nname = "ab"\nversion = "0.1.0"\n\n[[package]]\nname = "a"\nversion = "0.1.0"\n',
        "a",
        { from: "0.1.0", to: "0.2.0" },
      ),
    ).toBe(
      '[[package]]\nname = "ab"\nversion = "0.1.0"\n\n[[package]]\nname = "a"\nversion = "0.2.0"\n',
    );
  });
});
