# Who owns what (fixed, never changes)

Two agents build Quill at the same time. Each one only ever WRITES inside its own folders. Reading anything is fine.

| Agent | Writes only in | Branch / checkout |
|---|---|---|
| T3 (Claude Opus 5.5) "EXTENSION" | packages/extension/**, docs/extension/**, docs/STATUS-extension.md | branch `main`, folder /Users/ops/quill |
| Antigravity "ENGINE" | packages/engine/**, docs/engine/**, docs/STATUS-engine.md | branch `engine`, folder /Users/ops/quill-engine |

Frozen files (nobody edits): OWNERSHIP.md, docs/CONTRACT.md, package.json, pnpm-workspace.yaml, .gitignore, README.md.
If you need the contract changed, append a request to your own docs/<you>/REQUESTS.md and work around it. Never edit the other side's files, never "fix" their code, never revert their commits.
Only EXTENSION merges, and only `git merge engine` into main (clean merges, since the folders don't overlap). ENGINE never touches main or /Users/ops/quill.
Never: force-push, git reset --hard, git stash, git clean, rebase of shared history, deleting the other worktree.
