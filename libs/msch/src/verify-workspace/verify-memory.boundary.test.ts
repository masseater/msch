import { layer } from "@effect/vitest";
import { outputOf } from "@r_masseater/node-repo/process";
import { nodeServicesLayer } from "@r_masseater/repo-kit/node-repository-files";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { limitBytes, rowsOf, treeBytes, usedBytes } from "./verify-memory.ts";

/** @hime5 msch.test.verify-memory-boundary.none */
const NONE = 0;

layer(nodeServicesLayer)("the process table of this machine", (it) => {
  it.effect("is read from the real ps and weighs this process and the machine", () =>
    Effect.gen(function* weighing() {
      const text = yield* outputOf({ command: "ps", args: ["-eo", "pid=,ppid=,rss="] });
      const rows = rowsOf(text);
      const found = pipe(
        rows,
        Arr.some((row) => row.pid === process.pid),
      );

      expect(found).toBe(true);
      expect(treeBytes(rows, process.pid)).toBeGreaterThan(NONE);
      expect(usedBytes(rows)).toBeGreaterThanOrEqual(treeBytes(rows, process.pid));
      expect(usedBytes(rows)).toBeLessThan(limitBytes());
    }),
  );
});
