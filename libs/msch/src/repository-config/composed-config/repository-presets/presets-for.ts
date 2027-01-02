import { definePreset } from "@r_masseater/vpa-presets";
import { Option } from "effect";

import { agentDocs } from "./agent-docs.ts";
import { declaredDependencies } from "./declared-dependencies.ts";
import { dotnetStyle } from "./dotnet-style.ts";
import { moduleTree } from "./module-tree.ts";
import type { RepositoryFacts } from "./repository-facts.ts";
import { rustPresets } from "./rust-presets.ts";
import { uncountedFiles } from "./uncounted-files.ts";
import { workspaces } from "./workspaces.ts";

type LocalPreset = ReturnType<typeof definePreset>;

/** @hime5 msch.repository-presets.local-presets */
type LocalPresets = Readonly<Record<`local/${string}`, LocalPreset>>;

const tasksPreset = (run: Option.Option.Value<RepositoryFacts["run"]>): LocalPreset =>
  definePreset({
    reason: "検査とテストのタスクは、どのリポジトリでも同じ名前と中身で流す",
    parts: { run },
  });

/** @internal */
export const presetsFor = ({
  workspace,
  peers,
  usesCargo,
  run,
}: RepositoryFacts): LocalPresets => ({
  ...Option.match(workspace, {
    onNone: (): LocalPresets => ({}),
    onSome: (settings) => ({
      "local/agent-docs": agentDocs(settings),
      "local/dotnet-style": dotnetStyle(settings),
      "local/module-tree": moduleTree(settings),
      "local/uncounted-files": uncountedFiles(settings),
      "local/workspaces": workspaces(settings),
    }),
  }),
  ...Option.match(Option.all({ workspace, peers }), {
    onNone: (): LocalPresets => ({}),
    onSome: (facts) => ({
      "local/declared-dependencies": declaredDependencies(facts.workspace, facts.peers),
    }),
  }),
  ...Option.match(run, {
    onNone: (): LocalPresets => ({}),
    onSome: (tasks) => ({ "local/tasks": tasksPreset(tasks) }),
  }),
  ...rustPresets(usesCargo),
});
