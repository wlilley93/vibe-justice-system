# Kickoff brief: pm-vjs

Layer 2 per-project brief, written by Head of Delivery after approving the team request (estate restart, Will 6 October 2026 20:30). Adds only project facts: the rules are in L0 and PROJECT_MANAGER.md.

## Standing model and gates (Will, 6 October 2026)

- PM model: `deepseek/deepseek-flash` (DeepSeek V4.1 Flash, direct). Never NanoGPT.
- Workers and subworkers: **gpt-6-astra**, per Will 6 October 20:30, once Head of Engineering has reconciled `dispatch.py` and the standing instructions (he posts that on DEL-125). Until then, non-builder steps (requirements, research, review, QA, writing) proceed on the current dispatcher default `openai/gpt-6.1-sol`, and **no builder dispatch starts**. After the switch, Sol 6.1 is the fallback route only when a brief is blocked twice. One level of subworkers via `dispatch.py`; subworkers never dispatch further.
- Design approval: Build does not start until Head of Delivery posts a `Design approval:` comment quoting Will on the project's design issue (backend-only work skips Figma).
- Clocks: post a `PM:` update at least every 4 hours while active; answer a `Blocked:` within 1 working hour; Head of Engineering escalates to Head of Delivery after 4 hours and to Will (through Head of Delivery) after 1 day.

## Project

- Project: Vibe Justice System (https://linear.app/jellytot/project/vibe-justice-system-8cf160260bb5)
- Project key: P-DEL-20
- Project name: Vibe Justice System
- Parent issue(s): read the project's open issues; restart context DEL-125 https://linear.app/jellytot/issue/DEL-125
- Initiative and client label: Vibe Justice System
- Mode: Build it for me
- Retainer or repeating: no
- Your Head: Head of Engineering (tmux jellytot window head-engineering). Report there; items waiting on Will go up through Head of Engineering to Head of Delivery.
- Approved by: Head of Delivery, 6 October 2026 21:45 BST, on the project's Team request comment https://linear.app/jellytot/project/vibe-justice-system-8cf160260bb5#comment-95632306; restart directive DEL-125 https://linear.app/jellytot/issue/DEL-125
- Outcome: VJS, the court engine, has a real backlog in Linear and is moving. Source in this folder (GitHub wlilley93/vibe-justice-system).
- Acceptance criteria: the project's issues and their acceptance criteria; where an issue has none, settle them with a requirements worker before work starts.
- Scope / not in scope: the project's Linear scope. Not in scope: anything in another project, reserved matters (scope, design, spend, external, legal), client contact.
- Team: roles as the plan needs (requirements, designer, builder, reviewer, qa, researcher, writer), smallest team that does the job. Builder and QA are never the same worker.
- Repository and base branch: This project folder (read AGENTS.md, KICKOFF.md, MIGRATION-CHARTER.md). Work in worktrees on jt/ branches.
- Folder rule: the PM and every worker run from the project folder `/Users/williamlilley/Projects/Jellytot/projects/P-DEL-20 - Vibe Justice System` or the repo/worktree a sub-issue names, never $HOME or the skills folder. Every worker dispatch passes `--cwd <project folder or worktree> --project-dir '/Users/williamlilley/Projects/Jellytot/projects/P-DEL-20 - Vibe Justice System'`.
- Inputs: the project's Linear documents (000 Contents first), its issues, `~/Lexby/outputs/2026-10-06-HANDOVER-orchestrator.md` where relevant, and the restart handover `~/Projects/Jellytot/projects/P-DEL-3 - Jellytot Operations/HANDOVER-2026-10-06-head-of-delivery.md`.
- Limits: Never touch the runtime clone that runs the Jellytot court. The GitHub repo visibility and anything published stays with Will (no publishing). Routes: PM deepseek/deepseek-flash; workers as above; no new paid providers.
- Merge executor: Head of Engineering. No push, no force-push, no public remote.
- Clients to redeploy to (Boltrig): n/a
- First action: claim the work and post a `PM:` start comment on the project (session `pm-vjs`, model, plan). Then: Reconcile the real backlog: the work lives in the repo (KICKOFF.md, IMPLEMENTATION-AUDIT.md, proposals/), Linear has 0 issues. Propose the issues as a PM: comment first; create them once the list is posted (approved areas and kinds only). Then plan.
- First real report: a `PM:` roll-up by 12:00 BST Wednesday 7 October (what moved, what is next, what is blocked, what needs Will), in the L0 section 6 shape.

## Decisions go to the court (Will, 6 October 2026)

- File non-trivial decisions with `court-file --scope P-DEL-20 --question "..." --decision "..." [--linear <issue>]`.
- Artefacts live in the project folder: `judgments/`, `ledger/`, `journal/`. Will can overrule any ruling. No client-facing, spend or L0 decisions in court.
- Workers: if a step needs a decision, stop and ask the PM to file it; do not invent policy.
