---
name: ship-change
description: "Check a change to Dubtracker, open a pull request, and merge a queue of pull requests in the right order without conflicts. Use when the user asks to commit, push, open a PR, merge, or asks what is ready to go in."
---

# Ship a change

Commit, push and merge only when the user has asked for it. One request can cover several pull requests, if they say so.

## 1. Check

- `scripts/check.sh`, or `scripts/check.sh --engine` for a change in `engine/` or to the contract.
- **A changed demo:** build its set again (`node tools/build-demos.ts KEY`), and check that its render matches the version that the user chose (`cmp`).
- **A changed engine:** the demos must render byte for byte as before.
- `git status`: no renders, recordings or `_` files.

If a speed test fails, run it alone before you believe it. Never change an expected value only to make a test pass.

## 2. Open the pull request

- Branch from `origin/main`. One subject for each pull request.
- Title: what the user gets. Description: what changed, what stays the same, and the checks that you ran.
- If it needs an earlier pull request, branch from that branch and say so in the description.

## 3. Merge

`main` needs the check **CI passed**, on a branch that is up to date with `main`. CI takes 5 to 10 minutes.

```sh
gh pr checks N --watch --fail-fast --interval 30 && gh pr merge N --squash
```

Wait for it in the background, and do other work. Merge one at a time, oldest first. After each merge, the next branch is out of date:

- **It does not build on the merged branch:** `git fetch && git merge origin/main`, then push and wait for the checks.
- **It builds on the merged branch:** a squash gives `main` new commits, so an ordinary merge conflicts. When `main` has exactly the content of the merged branch, record the merge and keep your files:

  ```sh
  git fetch
  git diff --quiet MERGED_BRANCH origin/main && git merge -s ours origin/main -m "Merge main"
  git diff --stat origin/main      # must show only this pull request's changes
  ```

  If the first command finds a difference, something else went in. Do an ordinary merge and resolve it. `-s ours` would undo that work.

Never force-push, and never go around a failed check. Read the log of the failure first (`gh run view --log-failed`).

## 4. Afterwards

- Confirm that `main` passed its own CI run, because that is what gets deployed.
- Tell the user what is in, what is waiting and why.
