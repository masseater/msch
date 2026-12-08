import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { writeCompatPlan } from "./model/compat-plan.ts";
import { checkCompat } from "./model/compat.ts";
import { publishToNpm } from "./model/npm.ts";
import { dispatchPending, planOf, writePlan } from "./model/plan.ts";
import { proposeRelease } from "./model/propose.ts";
import { publishRelease } from "./model/release.ts";

/** @hime5 msch.publish-command.directory-argument */
const directory = Argument.String("directory").pipe(
  Argument.withDescription("The workspace directory"),
);

/** @hime5 msch.publish-command.plan */
const plan = Command.make("plan", { directory }, (input) =>
  planOf(input.directory).pipe(Effect.flatMap(writePlan)),
).pipe(Command.withDescription("Decides what publishing the workspace takes"));

/** @hime5 msch.publish-command.npm */
const npm = Command.make("npm", { directory }, (input) => publishToNpm(input.directory)).pipe(
  Command.withDescription("Publishes the workspace to npm"),
);

/** @hime5 msch.publish-command.release */
const release = Command.make("release", { directory }, (input) =>
  publishRelease(input.directory),
).pipe(Command.withDescription("Publishes the workspace as a GitHub Release"));

/** @hime5 msch.publish-command.compat */
const compat = Command.make("compat", { directory }, (input) => checkCompat(input.directory)).pipe(
  Command.withDescription("Checks the packed workspace against what it says it supports"),
);

/** @hime5 msch.publish-command.compat-plan */
const compatPlan = Command.make(
  "compat-plan",
  {
    since: Flag.String("since").pipe(
      Flag.withDescription(
        "Lists only the workspaces that changed since this commit, or every one when the root dependencies changed or the commit is unknown",
      ),
      Flag.optional,
    ),
  },
  (input) => writeCompatPlan(input.since),
).pipe(Command.withDescription("Lists the workspaces whose compatibility is checked"));

/** @hime5 msch.publish-command.dispatch */
const dispatch = Command.make(
  "dispatch",
  { ref: Argument.String("ref").pipe(Argument.withDescription("The ref to publish from")) },
  (input) => dispatchPending(input.ref),
).pipe(
  Command.withDescription("Starts the publish workflow for every version that is not out yet"),
);

/** @hime5 msch.publish-command.propose */
const propose = Command.make(
  "propose",
  { ref: Argument.String("ref").pipe(Argument.withDescription("The branch to raise versions on")) },
  (input) => proposeRelease(input.ref),
).pipe(
  Command.withDescription(
    "Opens the pull request that raises the version of every workspace changed since its release",
  ),
);

/** @hime5 msch.publish-command.publish @internal */
export const publishCommand = Command.make("publish").pipe(
  Command.withDescription("Plans and publishes a workspace to npm and GitHub Releases"),
  Command.withSubcommands([plan, npm, release, compat, compatPlan, dispatch, propose]),
);
