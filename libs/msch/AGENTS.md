# @r_masseater/msch

This workspace is `msch`, the owner's check policy. It finds problems in a repository (for example, the same set of values written twice) and provides the shared oxlint settings.

Some packages are useful on their own in repositories that do not use msch: vite-plus-adopt, the lint rule packages (oxlint-typed-rules and oxlint-plugin-decision) and the textlint rule preset. Keep publishing them to npm as separate packages.

msch depends on these packages and applies them itself. A repository with msch gets these rules and checks through msch alone.

In a repository with msch, do not use these packages directly anywhere else: do not list them in package.json, import them or configure them in vite.config.ts. msch checks this and reports every direct use. The packages msch applies are the packages of msch's own scope in msch's dependencies and peerDependencies. msch takes vite-plus-adopt and h56m, which other workspaces also import, as peers with an open range, so pnpm installs one copy of each that every workspace shares, even when a workspace pins another minor of a 0.x version.

msch is the one package that brings a whole philosophy into a repository, and it is not made for one owner: anyone who installs it gets the same checks and settings. Decide where a new check or setting goes by its reason, the sentence its message gives for why the code is wrong. When the reason is a choice the owner of the philosophy made (a convention, a layout, a way of working), when it is a setting that bundles the tools, or when it checks across several formats, it goes in msch; write a check on one format as a plugin of the engine that parses that format, so msch never parses a format itself. When the reason is a behaviour of a format, a tool or a runtime, it is right for anyone who uses that format whether or not they share the philosophy, so it goes in the engine of that format and msch only turns it on: fu4 for GitHub Actions, y8 for Markdown, wism for structure and imports, oxlint-typed-rules for code, vite-plus-adopt for Vite+, oxlint-plugin-decision for judging with a model.

Keep the owner's own environment out of msch: broker defaults, the marketplace copy, the default skills repository and the wake script go into the owner's repositories, in their vite.config.ts, never into a default of msch. msch reads names, scopes, repositories and URLs from the repository it runs in and never writes them into its source.

- A rule that needs other files to judge goes to the Claude Agent SDK, never `claude -p`, and a rule that one file decides goes to the decision model. Neither runs in CI, a hook or `verify`, because verdicts vary. (owner, 2026-11-29)
- Every module-level constant carries `/** @msch <concept-id> */`, and declaring one concept ID twice is an error. Every definition carries a prose JSDoc that explains its concept, which `no-comments` allows. Judge duplicates by concept ID, never by value, and pick a concept by its meaning. (owner, 2026-12-01)
