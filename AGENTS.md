# MIDI Inspector+ Agent Guidelines

- Never write, edit, delete, or run install/build/git commands inside `D:\Midi Extractor\Original`. It is a read-only reference.
- All code changes happen only inside `D:\Midi Extractor\MidiAnalyzer\midi-analyzer`. Ignore the stray `MIDI-Inspector` folder.
- Client-side only: no backend, DB, auth, or external APIs.
- Musical math on MIDI pitch numbers only; read `.agents/skills/midi-development/SKILL.md` before touching pitch, key, or transpose code.
- Minimal dependencies; no unrelated features (no playback, sheet music, MIDI editing, or MIDI export in v1).
- Preserve original license text and attribution.
- Use `systematic-debugging` for any bug before patching.
- Run build + tests before declaring a phase done.
- Test MIDI files live in `D:\Midi Extractor\test midi`.
