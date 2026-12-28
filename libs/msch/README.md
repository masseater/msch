# @r_masseater/msch

msch packages one check policy for every repository of an owner, and reads who that owner is from the repository it runs in. It requires Vite+ and Node.js 26 or later.

```sh
vp add -D @r_masseater/msch
vp exec msch
```

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/msch": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

| Skill                      | When to use                                        |
| -------------------------- | -------------------------------------------------- |
| `set-up-msch-repository`   | Adding msch and changing the root `vite.config.ts` |
| `configure-msch-workspace` | Changing the settings of a single workspace        |
| `fix-msch-findings`        | Running msch and fixing what it reports            |
| `release-msch-workspace`   | Raising versions and publishing a workspace to npm |

`msch` is the one command, and it works from any folder of the repository. Without a subcommand it runs every check. `msch verify` and `msch ci` run the tasks of the checks and keep the workflows current, `msch audit` looks up what changed outside the repository, and `msch publish` releases to npm. The modules that a `vite.config.ts` imports are the `exports` of `package.json`.

## Core Concepts

- **Check**: one rule about a repository. `vp exec msch` runs every check and reports what breaks it.
- **Owner**: whose repository it is, read from the repository itself, so the same policy serves any owner.
- **Audit**: the lookups whose answer changes without a commit, such as a new release upstream or a link whose target is gone. `msch audit <checkouts…>` runs them, and the checks never do.

## Published to

- npm: [@r_masseater/msch](https://www.npmjs.com/package/@r_masseater/msch)
