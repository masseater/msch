import { describe, expect, it } from "vite-plus/test";

import { modDirectoriesOf } from "./mod-directories.ts";

describe("modDirectoriesOf", () => {
  it("names the directory of each module the hooks file lists, and none without modules", () => {
    expect(modDirectoriesOf('{ "modules": ["./register.tsx"] }')).toStrictEqual(["hooks/"]);
    expect(modDirectoriesOf('{ "modules": ["./mod/register.tsx"] }')).toStrictEqual(["hooks/mod/"]);
    expect(modDirectoriesOf('{ "hooks": {} }')).toStrictEqual([]);
    expect(modDirectoriesOf("not json")).toStrictEqual([]);
  });
});
