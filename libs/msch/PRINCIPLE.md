# msch

持ち主以外の人も、自分のリポジトリに msch を入れて持ち主の思想に乗れる状態を保つ。

## ルール

- 思想と技術スタックは持ち主に特化してよい。
- 使う人が誰かは固定しない。名前、npm スコープ、リポジトリ、URL、パスは msch が動くリポジトリから読む。
- コメントは既定で次だけを許す。
  - `/** @hime5 <id> */`
    - TypeScript のファイルで値を持つ const の直上
    - TypeScript のファイルで値から導けない type・interface の直上
  - `/** @internal */`
    - TypeScript のファイルでパッケージ内部向けの export の直上
  - `/** @stability experimental */`、`/** @stability unstable */`
    - TypeScript のファイルで公開 export の直上
  - シバン（`#!`）
    - 実行するスクリプトの 1 行目
  - `# v<版>`
    - GitHub Actions のワークフローと action で sha に固定した `uses:` の行末
  - `# exit: <外す条件>`
    - ルートの pnpm-workspace.yaml の overrides・patchedDependencies・packageExtensions の各行末
    - ルートの Cargo.toml の [patch] の各行末
- 1 つの宣言に付ける @hime5・@internal・@stability は 1 つの JSDoc ブロックにまとめ、1 行に 1 タグずつ書く。タグが 1 つなら 1 行のブロックにする。
