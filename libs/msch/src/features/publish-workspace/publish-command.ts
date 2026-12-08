import { Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { checkChangedCompat } from "./model/compat-changed.ts";
import { writeCompatPlan } from "./model/compat-plan.ts";
import { checkCompat } from "./model/compat.ts";
import { publishToNpm } from "./model/npm.ts";
import { dispatchPending, planOf, writePlan } from "./model/plan.ts";
import { proposeRelease } from "./model/propose.ts";
import { publishRelease } from "./model/release.ts";

/** @hime5 msch.publish-command.directory-argument Positional argument naming the workspace folder that a publish subcommand acts on. */
const directory = Argument.String("directory").pipe(
  Argument.withDescription("The workspace directory"),
);

/** @hime5 msch.publish-command.plan Subcommand that works out which publishing steps a workspace needs and writes them for the workflow. */
const plan = Command.make("plan", { directory }, (input) =>
  planOf(input.directory).pipe(Effect.flatMap(writePlan)),
).pipe(Command.withDescription("Decides what publishing the workspace takes"));

/** @hime5 msch.publish-command.npm Subcommand that sends a workspace's package to the npm registry. */
const npm = Command.make("npm", { directory }, (input) => publishToNpm(input.directory)).pipe(
  Command.withDescription("Publishes the workspace to npm"),
);

/** @hime5 msch.publish-command.release Subcommand that ships a workspace as a GitHub Release with its assets. */
const release = Command.make("release", { directory }, (input) =>
  publishRelease(input.directory),
).pipe(Command.withDescription("Publishes the workspace as a GitHub Release"));

/** @hime5 msch.publish-command.compat Subcommand that checks a packed workspace against the runtimes and peers it claims to support. */
const compat = Command.make("compat", { directory }, (input) => checkCompat(input.directory)).pipe(
  Command.withDescription("Checks the packed workspace against what it says it supports"),
);

/** @hime5 msch.publish-command.compat-plan Subcommand that lists the workspaces whose compatibility CI must check. */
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

/** @hime5 msch.publish-command.compat-changed Subcommand that runs the compatibility check only on the workspaces a change touched. */
const compatChanged = Command.make(
  "compat-changed",
  {
    directories: Argument.String("directory").pipe(
      Argument.withDescription("The workspace directories that changed"),
      Argument.variadic(),
    ),
  },
  (input) => checkChangedCompat(input.directories),
).pipe(Command.withDescription("Checks the compatibility of the workspaces that changed"));

/** @hime5 msch.publish-command.dispatch Subcommand that starts the publish workflow from a ref for every workspace version not yet released. */
const dispatch = Command.make(
  "dispatch",
  { ref: Argument.String("ref").pipe(Argument.withDescription("The ref to publish from")) },
  (input) => dispatchPending(input.ref),
).pipe(
  Command.withDescription("Starts the publish workflow for every version that is not out yet"),
);

/** @hime5 msch.publish-command.propose Subcommand that opens the release pull request raising the versions of changed workspaces. */
const propose = Command.make(
  "propose",
  { ref: Argument.String("ref").pipe(Argument.withDescription("The branch to raise versions on")) },
  (input) => proposeRelease(input.ref),
).pipe(
  Command.withDescription(
    "Opens the pull request that raises the version of every workspace changed since its release",
  ),
);

/** @hime5 msch.publish-command.publish Entry of the release path, grouping every planning, npm, GitHub Release, compatibility, dispatch and proposal subcommand. @internal */
export const publishCommand = Command.make("publish").pipe(
  Command.withDescription("Plans and publishes a workspace to npm and GitHub Releases"),
  Command.withSubcommands([
    plan,
    npm,
    release,
    compat,
    compatPlan,
    compatChanged,
    dispatch,
    propose,
  ]),
);
