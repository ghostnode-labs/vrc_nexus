# Rules for Codex (and other non-Claude coding agents)

**Claude Code is the lead programmer for every GhostNode repository, including this one. Codex is only a fallback when Claude's quota is used up**
(owner, 2026-12-04); Claude reviews and merges everything Codex does afterwards. This file gives Codex the same rules Claude follows.

1. **Read `CLAUDE.md` in this repository first – every project rule there applies to you too**: answer the owner in German, UI texts German
   (new strings in `apps/vrc-nexus/renderer/i18n/*.tsv`, then `node scripts/i18n-build.js`), own code only (name studied projects in a comment,
   no copying), licences checked (app is AGPL-3.0-only), no secrets in code/Git/chat, tests with mocks only (never real VRChat/Nexus accounts),
   no US cloud service as a required part (CLOUD Act rule), 4-column grid and Apple-HIG basics for any UI, never publish the owner's e-mail address.
   The "helper agents & model routing" section of CLAUDE.md is Claude-specific – ignore it.
2. **18+ is off limits unless the owner's task explicitly names it:** never weaken Verified 18+, the owner lock, panic/safeword/stop
   (panic = NSFW content and tools off, stop = toys stop). NSFW details only in `apps/vrc-nexus/backend/CHANGELOG-NSFW.md`; public notes write "🔞 ***".
3. **Branches:** work only on your own branch `codex/<topic>`. **Never push to `claude/friendly-gates-kzgsll`** (every push there builds and publishes
   a release), never to `main`, `backup/**` or `work/**`, never create tags or releases, never force-push, never rewrite pushed history.
4. **No version bumps** (`package.json`, `package-lock.json`, `VERSION` in `backend/vrchat.js`), no README "### New in" notes, no changelog builds –
   Claude does that when releasing.
5. **Stay in your scope.** Do not touch files outside the task. Changes needed in another repository (website `ghostnode-labs/ghostenode`,
   bot `ghostnode-labs/node_discord`) or in database formats/migrations: stop and report instead.
6. **Run the tests before you finish:** `cd apps/vrc-nexus && npm test`; for renderer/backend changes also `cd apps/vrc-nexus-android && node build.mjs`.
   Report honestly what passed, what failed and what you could not test. Say "unsure" instead of guessing.
7. Commit messages neutral and in English. No pull requests unless the owner asks for one. User data (accounts, tokens, databases, logs) never in Git.
