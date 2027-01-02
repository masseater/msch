import { Array as Arr, Option, Record as Rec, pipe } from "effect";
import type { UserConfig } from "vite-plus";

/** @hime5 msch.banned-packages.replacements */
type Replacements = Readonly<Record<string, string>>;

type Banned = NonNullable<NonNullable<UserConfig["dependencyRules"]>["banned"]>;

const reasonFor =
  (reason: string, replacements: Replacements) =>
  (name: string): string =>
    pipe(
      Rec.get(replacements, name),
      Option.match({
        onNone: () => reason,
        onSome: (replacement) => `${reason}。${name} の代わりに ${replacement} を使う`,
      }),
    );

export const bannedWith =
  (replacements: Replacements) =>
  (stack: Banned): Banned =>
    pipe(
      Rec.toEntries(stack),
      Arr.flatMap(([reason, names]) =>
        pipe(Arr.groupBy(names, reasonFor(reason, replacements)), Rec.toEntries),
      ),
      Rec.fromEntries,
    );
