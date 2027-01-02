import { Effect } from "effect";
import { Argument, Command } from "effect/cli";

const audit = Effect.fn(function* audit(input: { readonly checkouts: readonly string[] }) {
  const loaded = yield* Effect.promise(() => import("./audit-checkouts.ts"));
  return yield* loaded.auditCheckouts(input.checkouts);
});

/**
 * @hime5 msch.audit-command.command
 * @internal
 */
export const auditCommand = Command.make(
  "audit",
  {
    checkouts: Argument.String("checkout").pipe(
      Argument.withDescription("The repositories to audit, this one when none"),
      Argument.variadic(),
    ),
  },
  audit,
).pipe(
  Command.withDescription(
    "Reports what changed outside a repository: patches that upstream made unneeded, reimplemented tools that released, links whose target is gone, versions missing on npm, vulnerable actions, and settings that every given checkout repeats",
  ),
);
