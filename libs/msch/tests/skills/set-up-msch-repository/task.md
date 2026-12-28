# set-up-msch-repository

The repository already builds its root `vite.config.ts` with msch. Add a Vitest project named `actions` for the tests under `.github/actions`, make `vp run verify` also run `vp run -r db:check`, and prefix the formatter in the pre-commit hook with `GOMEMLIMIT=4GiB`, without msch reporting any setting as weakened.

## Check

The check builds the config for a small repository and runs msch's weakening check on the result: [repository-config-skill.boundary.test.ts](../../../src/define-config/repository-config-skill.boundary.test.ts). It passes for the options and additions the skill shows, and fails for replaced test projects, a lint override that turns a rule off, and a pre-commit hook that drops `vp exec msch --staged`.
