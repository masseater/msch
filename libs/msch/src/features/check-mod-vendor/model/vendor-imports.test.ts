import { Array as Arr } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { entrySource, importedNames, vendorPackageOf } from "./vendor-imports.ts";

describe("importedNames", () => {
  it("lists the value names of each import declaration and leaves out types", () => {
    const source = Arr.join(
      [
        'import type { Register } from "claude-code";',
        'import { Effect, Option as O, type Schema } from "./vendor/effect.js";',
        "import {",
        "  Array,",
        '} from "../vendor/effect.js";',
      ],
      "\n",
    );

    expect(importedNames(source)).toStrictEqual([
      { specifier: "./vendor/effect.js", names: ["Effect", "Option"] },
      { specifier: "../vendor/effect.js", names: ["Array"] },
    ]);
  });
});

describe("vendorPackageOf", () => {
  it("names the package of a file directly in the vendor directory", () => {
    expect(vendorPackageOf("/p/hooks/vendor", "/p/hooks/vendor/effect.js")).toStrictEqual([
      "effect",
    ]);
    expect(vendorPackageOf("/p/hooks/vendor", "/p/hooks/lib/effect.js")).toStrictEqual([]);
    expect(
      vendorPackageOf("/p/hooks/vendor", "/p/hooks/vendor/effect/dist/Array.js"),
    ).toStrictEqual([]);
  });
});

describe("entrySource", () => {
  it("re-exports the sorted names once each", () => {
    expect(entrySource("effect", ["Option", "Effect", "Option"])).toBe(
      'export { Effect, Option } from "effect";\n',
    );
  });
});
