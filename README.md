# msch

![Logo](.github/logo.svg)

msch checks a repository against a single policy: it sets up the repository conventions, the concept check [hime5](https://github.com/masseater/hime5), the linters for Markdown, GitHub Actions workflows and structure, and the secret scan, and it ships the shared [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) preset. It sits on top of [Vite+](https://viteplus.dev), builds the settings in `vite.config.ts` and runs every check as a cached task of `vp run verify`.

## Install

msch requires Vite+ and Node.js 26 or later.

```sh
vp add -D @r_masseater/msch
```

## Use

Export what `defineConfig` of msch returns from the root `vite.config.ts`. Settings that the repository adds go in the object it takes:

```ts
import { defineConfig } from "@r_masseater/msch";

export default defineConfig();
```

Then run the checks:

```sh
vp run verify
```

The package ships agent skills that explain how to set up a repository, configure a workspace, fix findings and release a workspace. The [package README](libs/msch/README.md) lists them.

## License

[AGPL-3.0](LICENSE) for the repository. Each package states its own license in its own directory.
