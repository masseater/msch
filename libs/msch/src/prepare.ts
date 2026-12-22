import { installIn } from "@r_masseater/vpa";
import { dependencies } from "@r_masseater/vpa-dependencies";
import { gitHooks } from "@r_masseater/vpa-git-hooks";
import { skills } from "@r_masseater/vpa-skills";
import { Array as Arr, Effect, pipe } from "effect";

/** @hime5 msch.prepare.installers */
const INSTALLERS = pipe(
  [dependencies(), gitHooks(), skills()],
  Arr.map(({ name }) => name),
);

/** @internal */
export const prepare = (root: string): ReturnType<typeof installIn> =>
  installIn(root).pipe(
    Effect.withSpan("prepare", { attributes: { "msch.prepare.installers": INSTALLERS } }),
  );
