---
name: handoff
description: Capture an accurate session handoff when switching tasks, waiting on external client input (e.g., Jonathan Denblinden), or compacting long conversations. Adapted from mattpocock/skills.
---

# Session Handoff Protocol

When pausing work or handing off between sessions, document only directly observed facts in crisp bullets:

1. **Completed & Verified Changes**
   - Exact file paths (`file://`) created/modified
   - Exact test/build/audit commands run AFTER final edit and their exact counts/results
2. **Active Environment State**
   - Running background servers/ports (e.g., `vite` port `3300`) and `.env` / Netlify flags (`VITE_DEMO_MODE`, RLS status)
3. **Blocked on External Client / Hosting (`Jonathan / KDS Vilvoorde BV`)**
   - Unreceived credentials or business confirmations (PSP live keys, DNS SPF/DKIM, Peppol provider, Amelia historical export, lawyer sign-off on CGV)
4. **Concrete Next Action**
   - Single prioritized next command or ticket to resume immediately without re-reading the whole repository.
