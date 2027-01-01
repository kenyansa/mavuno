# Mavuno

A marketplace where Kenyan farmers list harvests early and buyers reserve them. `plan.md` is the spec (kept locally, not in the repository). Read the sections a task touches, and its phase in section 12, before starting. If the code and the spec disagree, stop and ask.

Portfolio project: provider sandboxes and made-up data only.

## Code rules

- **TypeScript only**, strict, including scripts and config. No JavaScript files, no `any`, no `@ts-ignore`. SQL belongs in migrations, matching and the ledger.
- **npm only.** Node.js 24. Commit `package-lock.json`.
- **One application, clear modules.** A module uses another through its public functions, never its tables.
- **Check all input with Zod.** Schemas used by both sides live in `packages/shared`.
- **Every route** has a sign-in and permission check, or is on the short list of public routes.
- **Never edit a migration that has been pushed.** Add a new one.
- Text shown to users is translated: Swahili and English, plain and short. Every screen works on a phone and meets WCAG 2.2 AA.
- Fees, distances and limits are settings, never fixed in code.
- Comments say why, not what. Add a library only when it clearly earns its place.

## Safety rules

- **Money** is whole cents (`BIGINT`), never floating point. The ledger is append-only: correct with a new entry.
- **Never oversell.** Change quantities under a row lock, backed by a database constraint.
- **State changes** use `UPDATE ... WHERE status = :expected` and write to the audit log in the same transaction.
- **SMS and payouts** are queued in the same transaction as the change that caused them.
- **An M-Pesa timeout is not a failure.** Query the status before trying again. Callbacks must be safe to repeat.
- **Before a deposit, the API never sends** phone numbers, pins, or a distance measured from the pin.
- **Never log** phone numbers, codes, ID numbers or pins. Never commit `.env`, keys or real personal data.

## Tests

- Behaviour changes come with a test. Write money, quantity and state-change tests first.
- Use real Postgres in tests, and fakes for SMS and M-Pesa.
- Never weaken or skip a test to make something pass.
- While working, run only the tests for what changed. Run everything once before merging.

## Git

- **Never commit straight to `main`** after the first commit.
- **Each phase gets a branch and a pull request**, such as `phase-1-catalogue`. Split a large phase into one branch and PR for each significant feature, such as `feat/harvest-map`.
- **Commit in small steps**, one working piece at a time. Each commit builds and passes its tests.
- **Messages:** Conventional Commits, such as `feat(listings): hold back 20% until harvest is confirmed`. Add a body when the reason is not obvious.
- **Author:** the owner's own git identity. No `Co-Authored-By` or "Generated with" lines.
- **PR description:** what changed, why, how it was tested, and screenshots for screens.
- **Merge without asking only when** typecheck, lint, all tests and CI pass, there are no conflicts, and the phase's "Done when" is met (for a feature PR, its own part of it). Use a merge commit, to keep the small commits, then delete the branch.
- **If anything fails, do not merge.** Fix it on the branch. If it cannot be fixed, stop and report.
- Never force-push `main`, skip hooks, or turn off a check to get a merge through.

## Commands

- `npm run setup`, `npm run db`, `npm run db:migrate`, `npm run dev`: start from nothing.
- `npm run typecheck`, `npm run lint`, `npm test`. One file: `npx vitest run places`.
- `npm run test:e2e`: the browser tests. Keep `node e2e/server.ts` open in another window to repeat them quickly.
- `npm run video`: records `docs/demo.webm` again, with `node e2e/server.ts` open.
- `npm run sms`: the newest fake SMS. `npm run db:psql`: look inside the database.
- `npm run ussd -- <phone>`: the USSD menu, for a farmer who has signed up.
- `npm run staff -- <phone> admin "<name>"`: add a member of staff.
- `docker compose -f infra/render/check.yaml up --build --wait`: the single container for Render, at http://localhost:8091 (docs/render.md).
- `DEMO=on` in `.env`: the demo story at `/demo`, and sample harvests (docs/adr/0009).
- `npm run docker`, `npm run docker:sms`, `npm run docker:stop`: the whole app in Docker, at http://localhost:8090.

## Working

- One phase at a time. After merging, report briefly and stop.
- Costly decisions get a short record in `docs/adr/`; ask first if they change the spec.
- Keep this file short, and its commands up to date.
