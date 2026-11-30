#!/usr/bin/env node
import { Command } from "effect/cli";

import { runCli } from "#/app/runtime.ts";
import { wakeOnRedMain } from "#/features/wake-project/index.ts";
import manifest from "#package.json" with { type: "json" };

const command = Command.make("msch-wake", {}, () => wakeOnRedMain()).pipe(
  Command.withDescription(
    "Tells the credential broker that this GitHub Actions run failed, so the project gets asked to fix it",
  ),
);

runCli("msch-wake")(Command.run(command, { version: manifest.version }));
