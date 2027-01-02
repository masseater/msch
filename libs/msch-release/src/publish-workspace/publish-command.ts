import { Boolean as Bool, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import type { Outputs } from "./check-compat/index.ts";

/** @hime5 msch.publish-command.directory-argument */
const directory = Argument.String("directory").pipe(
  Argument.withDescription("The workspace directory"),
);

/** @hime5 msch.publish-command.plan */
const plan = Command.make("plan", { directory }, (input) =>
  Effect.promise(() => import("./dispatch-publish/index.ts")).pipe(
    Effect.flatMap((loaded) =>
      loaded.planOf(input.directory).pipe(Effect.flatMap(loaded.writePlan)),
    ),
  ),
).pipe(Command.withDescription("Decides what publishing the workspace takes"));

/** @hime5 msch.publish-command.npm */
const npm = Command.make("npm", { directory }, (input) =>
  Effect.promise(() => import("./publish-npm/index.ts")).pipe(
    Effect.flatMap((loaded) => loaded.publishToNpm(input.directory)),
  ),
).pipe(Command.withDescription("Publishes the workspace to npm"));

/** @hime5 msch.publish-command.release */
const release = Command.make("release", { directory }, (input) =>
  Effect.promise(() => import("./release.ts")).pipe(
    Effect.flatMap((loaded) => loaded.publishRelease(input.directory)),
  ),
).pipe(Command.withDescription("Publishes the workspace as a GitHub Release"));

const outputsOf: (built: boolean) => Outputs = Bool.match({
  onFalse: () => "fresh",
  onTrue: () => "built",
});

/** @hime5 msch.publish-command.compat */
const compat = Command.make(
  "compat",
  {
    directory,
    built: Flag.Boolean("built").pipe(
      Flag.withDescription(
        "Packs the workspace and its dependencies from their existing build outputs instead of building them",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) =>
    Effect.promise(() => import("./check-compat/index.ts")).pipe(
      Effect.flatMap((loaded) => loaded.checkCompat(input.directory, outputsOf(input.built))),
    ),
).pipe(Command.withDescription("Checks the packed workspace against what it says it supports"));

/** @hime5 msch.publish-command.compat-plan */
const compatPlan = Command.make("compat-plan", {}, () =>
  Effect.promise(() => import("./check-compat/index.ts")).pipe(
    Effect.flatMap((loaded) => loaded.writeCompatPlan()),
  ),
).pipe(Command.withDescription("Lists the workspaces whose compatibility is checked"));

/** @hime5 msch.publish-command.dispatch */
const dispatch = Command.make(
  "dispatch",
  { ref: Argument.String("ref").pipe(Argument.withDescription("The ref to publish from")) },
  (input) =>
    Effect.promise(() => import("./dispatch-publish/index.ts")).pipe(
      Effect.flatMap((loaded) => loaded.dispatchPending(input.ref)),
    ),
).pipe(
  Command.withDescription(
    "Starts the publish workflow of every unpublished workspace whose dependencies are out",
  ),
);

/** @hime5 msch.publish-command.propose */
const propose = Command.make(
  "propose",
  { ref: Argument.String("ref").pipe(Argument.withDescription("The branch to raise versions on")) },
  (input) =>
    Effect.promise(() => import("./propose-release/index.ts")).pipe(
      Effect.flatMap((loaded) => loaded.proposeRelease(input.ref)),
    ),
).pipe(
  Command.withDescription(
    "Opens the pull request that raises the version of every workspace changed since its release",
  ),
);

/**
 * @hime5 msch.publish-command.publish
 * @internal
 */
export const publishCommand = Command.make("publish").pipe(
  Command.withDescription("Plans and publishes a workspace to npm and GitHub Releases"),
  Command.withSubcommands([plan, npm, release, compat, compatPlan, dispatch, propose]),
);
