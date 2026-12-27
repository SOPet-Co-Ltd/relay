---
name: bug-fix-loop
description: >-
  Repeatedly check the codebase for errors and bugs, fix any issues found, and
  loop until 3 consecutive passes find zero errors and zero bugs. Use when the
  user asks to hunt for and fix errors/bugs in a loop until clean for 3 times.
---

# Bug Fix Loop

Iteratively audit, verify, and fix errors and bugs until **3 consecutive clean
passes** complete with zero issues found.

## State

- `clean_passes = 0` (stop condition: `clean_passes === 3`)
- Track each pass number, what was checked, issues found, and fixes applied.

## Loop Procedure

Repeat the following pass until `clean_passes === 3`:

### 1. Run Automated Checks

From the repository root, run:

```bash
npm run typecheck && npm run lint && npm test
```

Run `npm run build` as well when changes touch routes, Server Components, Next.js
config, or build-time behavior.

### 2. Inspect for Bugs (Beyond Automated Checks)

Review the target scope (or recent changes / `git diff` if no scope is given)
for real bugs that linters and existing tests miss. Vary your focus across
consecutive clean passes so each pass provides a fresh check:

- **Logic & edge cases**: null/undefined handling, boundary values, race
  conditions, unhandled errors, stale state.
- **Security & data integrity**: auth/session/role checks
  (`src/lib/permissions.ts`), input validation, Prisma query safety, missing
  guards.
- **UI & i18n parity**: broken states, hydration mismatches, missing keys
  between `src/i18n/messages/en.ts` and `src/i18n/messages/th.ts`.

### 3. Evaluate the Pass

- **If any error or bug is found:**
  1. Fix the root cause with a minimal, focused edit (do not silence errors with
     `@ts-ignore`, `any`, or `eslint-disable`).
  2. Add or update tests when behavior changes.
  3. Set `clean_passes = 0`.
  4. Start the next pass immediately.
- **If zero errors and zero bugs are found:**
  1. Increment `clean_passes += 1`.
  2. Log the clean pass (e.g., `Clean pass 1/3`, `Clean pass 2/3`,
     `Clean pass 3/3`).
  3. If `clean_passes < 3`, start the next pass with a fresh inspection focus.

## Guardrails

- Follow all repo rules: do not edit `src/generated/prisma`, do not run
  destructive Prisma commands, do not bypass auth/permissions, and do not run
  git commits or pushes unless asked.
- If the same error persists after 3 fix attempts, or a check is blocked by an
  external dependency/environment issue, stop and report the blocker to the user
  instead of looping indefinitely.

## Final Report

Once `clean_passes === 3`, report:

1. Total passes executed and confirmation of 3 consecutive clean passes.
2. Each error/bug found and fixed (with file links).
3. The exact verification commands run and their final results.
