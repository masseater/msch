# @r_masseater/msch

This workspace is `msch`, the owner's check policy. It finds problems in a repository, runs the concept check hime5, and provides the shared oxlint settings.

Some packages are useful on their own in repositories that do not use msch: vite-plus-adopt, the lint rule packages (oxlint-typed-rules and oxlint-plugin-decision) and the textlint rule preset. Keep publishing them to npm as separate packages.

msch depends on these packages and applies them itself. A repository with msch gets these rules and checks through msch alone.

In a repository with msch, do not use these packages directly anywhere else: do not list them in package.json, import them or configure them in vite.config.ts. msch checks this and reports every direct use, found with parsers: the dependency fields and scripts of package.json, the string literals of JavaScript and TypeScript, and the words of shell commands in shell scripts, git hooks and the `run` steps of YAML. A name listed as data, such as in the `allowedDuplicatedPackages` of tsconfig.json, is not a use. The packages msch applies are the packages of msch's own scope in msch's dependencies and peerDependencies. msch takes vite-plus-adopt and h56m, which other workspaces also import, as peers with an open range, so pnpm installs one copy of each that every workspace shares, even when a workspace pins another minor of a 0.x version.

Every setting msch hands out, such as a section that `repositoryConfig` builds, a lint preset or the Renovate preset, comes with a check in msch that it is actually used. A repository can drop, override or never load a setting, and the setting then stops working without anyone noticing. When msch hands out a new setting, add the check in the same change.

Decide where a check or setting goes by its reason, the sentence its message gives for why the code is wrong.

- In an engine: the reason is a behaviour of a format, a tool or a runtime, so the check is right for anyone who uses that format whether or not they share the philosophy. It goes in the engine of that format, and msch only turns it on: fu4 for GitHub Actions, y8 for Markdown, wism for structure and imports, oxlint-typed-rules for code, vite-plus-adopt for Vite+, oxlint-plugin-decision for judging with a model. The engine layers only read and run; the rules live in the engine's presets.
- In msch: the reason is a choice of the philosophy (a convention, a layout, a way of working), the setting bundles several tools, or the check compares several formats. Write a check on one format as a plugin of the engine that parses that format, so msch never parses a format itself.
- In neither: a check that only one repository needs goes in that repository and runs from its `verify`. The owner's own environment (broker defaults, the marketplace copy, the default skills repository) goes in the owner's repositories, in their vite.config.ts. Claude hooks and skills go in the owner's skills repository, and Cloudflare resources in the repository that deploys the owner's services.

- A rule that needs other files to judge goes to the Claude Agent SDK, and a rule that one file decides goes to the decision model. Neither runs in CI, a hook or `verify`, because verdicts vary.
- The concept check is hime5 (`libs/hime5`), and msch only runs it. A constant that holds a value carries `/** @hime5 <concept-id> */` on one line above it, and hime5 checks it. No other comment is written: the comment check bans every comment except those an entry of `comments.allow` in `repositoryConfig` allows, and each entry names its files and its place: above a value const, an underived type or an export, on a given line, after given code on the same line, or within given sections of a YAML or TOML file. The comments and declarations of JavaScript and TypeScript are read with the oxc parser of rolldown, and the other languages with tree-sitter.
