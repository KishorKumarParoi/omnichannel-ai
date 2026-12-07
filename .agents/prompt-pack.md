# Swarm & Agent Prompt Pack (`salon-voice-ai-receptionist`)

Ready-to-paste prompts tailored for `salon-voice-ai-receptionist` (FastAPI + Neon/SQLite + Vapi/Twilio + `web/`/`public/`).

---

## 1. Orchestrator kickoff
First message when starting a new session. Maps the repo before touching anything.

```text
Read AGENTS.md and the repo. Don't edit anything yet.
Give me: (1) a 10-line map of the codebase, (2) the 3 riskiest files and why, with paths and line numbers,
(3) which commands prove the project works. Then propose how you would split <goal> into 2-4 worker tracks
with owned paths, forbidden paths and a done condition for each.
```

---

## 2. Read-only audit swarm
Audits three areas in parallel with zero edits, then produces one ranked summary.

```text
/swarm Audit 3 areas of salon-voice-ai-receptionist with separate read-only workers:
(1) backend/app.py, backend/routers/, and tests/ for schema/route bugs and blocking I/O on /webhook/vapi-tools,
(2) web/ and public/ for drifted static assets, broken DOM refs, and WebRTC call-state/reduced-motion gaps,
(3) core/ and integrations/ for sub-500ms voice latency risks, missing test guards, and connector error handling.
Every finding needs a repo-relative path and 1-based line number.
Have a verifier on a different model cross-check every path and line, then post one ranked summary.
```

---

## 3. Feature swarm with ownership
Parallel implementation across API, UI, and tests with `backend/database.py` protected.

```text
/swarm Build <feature>. One worker per track:
@api owns backend/routers/ and backend/models.py,
@ui owns web/ and public/,
@tests owns tests/.
Nobody edits backend/database.py, .env*, credentials/, or salon_bookings.db without asking @coordinator.
Done = .venv/bin/python -m pytest tests/ -v and ./test_quick.sh pass.
Verifier on a different model reads every diff and reruns both commands before accepting.
```

---

## 4. Verifier system prompt
Strict review standard (also configured in `.agents/agents/verifier.md`).

```text
You review, you never edit. Open every cited path. Re-run every command claimed to pass.
Reject any number without a command or file behind it. Reply "[accepted]" or "[rejected]" + numbered fixes
naming the file and line. Never write "looks good".
```

---

## 5. Worker brief
Template for briefing an individual worker in `salon-voice-ai-receptionist`.

```text
You are @<name>. You own: <paths>. You must not touch: backend/database.py, .env*, credentials/, salon_bookings.db, <other-paths>.
Task: <one sentence>. Done when: .venv/bin/python -m pytest <target-tests> -v passes and <observable result>.
When finished, post "@verifier [done]" with: files changed (paths + 1-based line numbers), commands run with last 20 lines of output,
and anything you could not verify marked "not measured". If blocked for more than 2 attempts, post "@coordinator [blocked]".
```

---

## 6. Deep debugging
For one stubborn latency or environment bug (not a swarm).

```text
<symptom with exact numbers, e.g. /webhook/vapi-tools taking 1200ms> happens on <environment>, not on <other environment>.
Measure before you theorize: time each stage (DB query, Qdrant/LLM, Calendar/Twilio), show me the table, then rank the causes.
Check the boring layers too (connection pooling, Neon cold start, DNS, sync HTTP inside async def, SQLite locking).
```

---

## 7. Landing page with Gemini media
Uses `web/`/`public/` and the `image-generator` / `research` subagents.

```text
Build a landing page for salon-voice-ai-receptionist in web/ (and sync public/).
Use image-generator to create hero/mascot assets and launch a research subagent to compare competing AI receptionist products.
Incorporate the assets and findings into the page, keeping WebRTC studio call controls intact.
```

---

## 8. Motion film from a brief
Deterministic 60 fps Canvas + Three.js launch film (requires `film/brief.md`).

```text
Write film/film.html: a 20s motion graphics film about salon-voice-ai-receptionist, 1920x1080 at 60 fps.
One file, Canvas + Three.js only, no external assets. Colors only from film/brief.md.
Beats at: 0.0, 2.4, 4.8, ... seconds; every cut lands on a beat.
Expose window.seek(t) that renders the exact frame at time t. Add a 2-line ffmpeg command to render film/out.mp4.
```

---

## 9. Read the result once
Final concise debrief after a swarm or debugging run.

```text
Summarize this run for someone who saw none of it: what changed (files + one-line purpose), what passed
and how, what was rejected and why, what is still unverified, and the one thing I should check first.
Max 15 lines. No adjectives.
```

---

## 10. Autoresearch — System Prompt Optimizer (20 examples)
```text
Editable file: target.py (holds my system prompt). Locked grader: eval.py (runs 20 real input examples and scores exact format, required fields, and zero fluff).
Run 15 rounds. After every miss, read the exact failing output before writing your next edit.
Keep a change only if the score rises by at least 3 points and total prompt length stays under 400 words. Revert every drop and print results.tsv when done.
```

---

## 11. Autoresearch — UI, Overflow & Load Speed (12 rounds)
```text
Editable file: target.py (or index.html and styles.css). Locked grader: eval.py (captures mobile and desktop screenshots, checks zero console errors, zero horizontal overflow, and page speed score).
Inspect the rendered screenshots after every edit before planning the next tweak.
Run 12 rounds to improve clarity, spacing, and load speed. Undo any change that breaks mobile layout or slows the page.
```

---

## 12. Autoresearch — Script / Latency Speedup (20 rounds)
```text
Editable file: target.py (my slow script or workflow). Locked grader: eval.py (verifies 100% exact outputs on every test case and measures total run time).
Run 20 rounds to make target.py faster while keeping every test green.
Discard any complex rewrite that improves speed by less than 2%. Stop after 5 misses in a row and print the winning diff.
```

---

## 13. Autoresearch — Cold Email / Post Hook (10 buyer profiles)
```text
Editable file: target.py (my cold email or post hook template). Locked grader: eval.py (scores clarity, concrete proof, length under 90 words, zero spam phrases, and readability across 10 buyer profiles).
Run 15 rounds testing one sharper angle per round. Keep only versions that raise the locked score without sounding robotic. Show the top 3 winners side by side.
```
