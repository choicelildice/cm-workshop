<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Boards are the only copy of the user's work

Boards live solely in the user's browser: `localStorage` for structure,
IndexedDB for images. There is no server copy. The only backups are the
pre-upgrade generations the app itself keeps in the same browser. This app is
in use with a customer. Erasing a board is unrecoverable.

`npm run check:data-safety` runs before every build. It matches named
functions in `src/lib/projects.ts`, `src/components/Canvas.tsx` and
`src/components/WorkshopApp.tsx` by regex, so read it before renaming anything
it names. It enforces:

- Nothing wipes storage wholesale (`localStorage.clear`, `deleteDatabase`).
- Only `deleteProject` may remove a board; nothing may remove the project
  index. Pre-upgrade backups may be removed only by `pruneBackupGenerations`,
  which keeps the two newest generations. A pre-projects legacy board may be
  removed only by `adoptLegacyBoard`, and only after its copy is confirmed
  written. Removing credentials, tokens or the kinds config is fine anywhere.
- `saveProjectData` refuses to replace a board that has content with an empty
  one. Deliberate emptying passes `allowEmpty`.
- Image blob cleanup unions image ids across *every* project, the open board,
  both undo/redo stacks and the pieces every sewn image records, never just
  the open board. This keep-set only ever widens.
- Anything that must see every board enumerates by key prefix
  (`allBoardIds`), never through the project index, which can be corrupt.
- Canvas checks each loaded board against what was stored
  (`checkLoadIntegrity`) and pauses saving on a mismatch; WorkshopApp snapshots
  every board before the first code path that can write one.
- A failed save is never silent: `write()` reports failure, the banner shows it.
- Fields added to stored shapes after launch are optional, so boards saved
  earlier still load.

When adding anything that touches persistence: keep new fields optional, strip
runtime-only keys before storing (React Flow's `selected`) on every write
path, and prove old saved data still loads by running the old and new shapes
through the load path rather than reasoning about it. A change near the
load-integrity or load-claim code gets a unit test for the exact sequence
changed and a sentence in the PR body asking Code Review to look at it.

# How we ship

In force since 2026-12-11. Before that, production was deployed from the CLI
ahead of review; PR descriptions from that period say so.

- **One backlog.** ROADMAP.md: Now in priority order, Recently shipped dated by
  month, Later, Explicitly not doing. The feature commit moves its line. Delete
  stale lines rather than let them rot.
- **Gates.** `npm run build` runs the data-safety check, the unit tests and the
  Next build. On top of that: `npx tsc --noEmit` clean, `npm run lint` with no
  errors and no warnings, and the `scripts/e2e` scripts against a production
  build. The e2e proof is the `e2e` GitHub Actions run on the exact head
  commit (`.github/workflows/e2e.yml`, which runs every script but
  `pause-probe.mjs`); quote its run and result. Local runs are optional: on a
  spare port you own, with Google Chrome, and with `APP_PASSWORD` set or a
  server started with `ALLOW_NO_PASSWORD=1` and no code. Dev mode double-runs
  effects, so proof is never on `next dev`. Each feature adds its own e2e
  script; the workflow picks it up.
- **Name the commit, the base and the tree.** Every verification, review and
  QA report says which commit it ran on, what it was based on, and whether that
  was a clean clone of the PR tip or a workspace with other branches applied.
  Run the gates on the exact commit you push, after the last edit, and quote
  that run. A stacked PR's GitHub base is its actual parent branch.
- **Independent checks.** Code Review and QA run in parallel on the same
  commit. QA reproduces and bisects, then hands off; the developer finds the
  cause. Security reviews any PR that touches auth, the API routes, share links,
  dependencies, a new storage path (localStorage, IndexedDB, blob), new
  rendering of user-supplied content, or anything that builds or consumes a
  URL or data URL.
- **Joe tries features** on the PR's Vercel preview for the exact commit before
  merge, from a "What to try" list in the PR body. Bug fixes and refactors skip
  this step.
- **Joe approves every merge** directly, in the developer's own session, even
  when relayed. Land stacks bottom-up with `but land`. GitHub refuses
  `gh pr merge` on GitButler-registered stacks and shows the stacked PRs as
  CLOSED once their base branch is deleted (developer-confirmed), so leave a
  comment pointing at the commits on main. Production deploys from pushes to
  main through the Vercel git integration, never from the CLI.
- **Report to all role sessions** after landing: main sha, deployment, gates.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
