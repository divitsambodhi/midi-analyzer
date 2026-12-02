# MIDI Inspector+

Turn a MIDI melody into flute-friendly note names and play along with a synchronized highlight. Open a Standard MIDI File, choose a track, and compare its original notes with a natural-note version.

## From file to flute in four steps

1. **Open a MIDI file.** Inspect its tracks, timing and events. Select the track carrying the melody.
2. **Open Simple Notes.** Read repeated notes in order and chords in brackets. Toggle octaves or multiline layout to suit your practice sheet.
3. **Simplify to natural notes.** Start with Smart, review the changed-note list, and use Lower or Higher for a consistent direction. Shift whole octaves to bring the phrase into your range.
4. **Listen or copy.** Play either sequence in its original rhythm or in even steps. Follow the highlight, select a note to start there, or copy the displayed text.

## How Simplify works

- Each black-key pitch moves one semitone to an adjacent natural note. Natural pitches stay in place.
- Smart chooses the unique neighbour in the detected or manually selected scale. Ties use the previous pitch, then the next pitch, then the lower neighbour.
- Lower always moves down and Higher always moves up. Duplicate pitches within a simplified chord merge.

## Reading the result

The key panel uses key-signature metadata when available. Otherwise it estimates a key from pitch durations and shows the relative key and alternatives. An estimate can be ambiguous. The Middle C setting changes octave labels only.

The player uses a simple synthesized flute voice. Octave shifts outside the MIDI range produce warnings, and the player skips those pitches. The inspector supports reading, listening and copying note text. MIDI editing and export are outside its scope.

## Privacy

Files never leave the browser. Parsing, key estimation, simplification and audio synthesis run locally. The application has no analytics or backend. The light/dark preference is stored locally when browser settings allow it.

## Development

Use Node 24 LTS (24.15 or later recommended) and npm. Run commands from the repository root.

| Command | Purpose |
| --- | --- |
| `npm ci` | Install the locked dependencies |
| `npm run dev` | Start the local development server |
| `npm test` | Run Vitest |
| `npm run typecheck` | Check Astro, Vue and TypeScript |
| `npm run build` | Generate the static site in `dist/` |
| `npm run preview` | Serve the last build locally |
| `npm run predeploy-check` | Check types, run tests, build and scan the output |

## Project structure

| Path | Contents |
| --- | --- |
| `src/pages/` and `src/components/` | Astro entry page, inspector panels and player controls |
| `src/tools/midi-inspector/` | MIDI parser, view model and integration tests |
| `src/utils/` | Note extraction, keys, simplification, playback timing and synthesis |
| `src/lib/` | Clipboard and shared interface utilities |
| `public/` | Local icons |
| `docs/` | Original extraction plan |

## Screenshots

![MIDI Inspector+ screenshot 1](assets/ss1.png)

![MIDI Inspector+ screenshot 2](assets/ss2.png)

![MIDI Inspector+ screenshot 3](assets/ss3.png)

## Attribution

MIDI Inspector from [pmaxhogan/tools](https://github.com/pmaxhogan/tools), copyright 2026 Max Hogan. This standalone adaptation adds flute-oriented note extraction, key estimation, natural-note simplification, octave controls and synthesized playback with synchronized highlighting. Distributed under the [MIT License](LICENSE).
