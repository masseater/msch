# @r_masseater/msch

msch packages one check policy for every repository of an owner, and reads who that owner is from the repository it runs in. It requires Vite+ and Node.js 26 or later.

```sh
vp add -D @r_masseater/msch
vp exec msch
```

The package ships agent skills in `skills/`. Add `permissions: { "@r_masseater/msch": { skills: true } }` to `pnpm-workspace.yaml` and `vp install` links them into the skill directories of your agents.

| Skill                     | When to use                                 |
| ------------------------- | ------------------------------------------- |
| `msch-checks`             | Running msch and fixing what it reports     |
| `msch-publishing`         | Releasing a workspace to npm or GitHub      |
| `msch-repository-config`  | Building the root `vite.config.ts`          |
| `msch-workspace-settings` | Changing the settings of a single workspace |

`msch` is the one command. Without a subcommand it runs every check against the repository, and `msch <subcommand>` runs one of the lookups and release steps that the skills above describe. The modules that a `vite.config.ts` imports are the `exports` of `package.json`.

## Published to

- npm: [@r_masseater/msch](https://www.npmjs.com/package/@r_masseater/msch)
