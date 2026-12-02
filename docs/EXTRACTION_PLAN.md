# MIDI Inspector+ Extraction Plan

## 1. Tech Stack & Workspace Structure (from `D:\Midi Extractor\Original\tools`)
- **Framework:** Astro (`^7.4.13`) with `@astrojs/vue` (`^7.1.6`) + Vue 3 (`^3.5.46`)
- **Language:** TypeScript (`^6.0.3`, strict via `astro/tsconfigs/strict`)
- **Bundler:** Vite (`^8.4.0`, via Astro) + `@tailwindcss/vite` (`^4.3.5`)
- **Styling:** Tailwind CSS v4 (`^4.3.5`), `tw-animate-css`, `class-variance-authority`, `clsx`, `tailwind-merge`, `reka-ui`, `@lucide/vue`
- **Package Manager:** `npm` (`package-lock.json` present)
- **Node Version:** `>=26.0.0` (`.nvmrc` specifies `26`)
- **Test Runner:** Vitest (`^5.1.2`) + `@vue/test-utils` (`^2.6.0`) + `happy-dom` (`^21.0.4`)
- **Monorepo/Workspace:** Single app under `tools/` (no npm/pnpm workspaces; `mc-pipeline/`, `training/`, `worker/` are separate non-app folders).
- **Is the UI React + Tailwind?** **No.** It is **Astro + Vue 3 + Tailwind CSS v4** (with `reka-ui` primitives).

## 2. Exact Files Needed for MIDI Inspector
### Core MIDI Logic & Tests
- `src/tools/midi-inspector/index.ts` (pure Standard MIDI File parser + live Web MIDI message decoder)
- `src/tools/midi-inspector/index.test.ts` (unit tests)
- `src/tools/midi-inspector/meta.ts` (tool metadata & options)
- `src/tools/types.ts` (`ToolError`, `ToolLogic`, `ToolMeta` types)

### UI & Shared Components
- `src/components/tool/panels/MidiPanel.vue` (bespoke UI panel for file drop, track/event display, live MIDI monitor)
- `src/components/tool/CopyButton.vue`
- `src/components/tool/ErrorBanner.vue`
- `src/components/tool/FileDrop.vue`
- `src/components/Toaster.vue` (used by `toast` from `CopyButton.vue`)
- `src/components/ui/button/Button.vue` & `index.ts`
- `src/components/ui/label/Label.vue` & `index.ts`
- `src/components/ui/segmented/Segmented.vue` & `index.ts`
- `src/components/ui/switch/Switch.vue` & `index.ts`

### Shared Utilities & Styles
- `src/lib/format.ts` (`formatBytes`)
- `src/lib/stick-to-bottom.ts` (`useStickToBottom`)
- `src/lib/clipboard.ts` (`copyText`, used by `CopyButton.vue`)
- `src/lib/toast.ts` (`toast`, used by `CopyButton.vue`)
- `src/lib/carry-input.ts` (used by `FileDrop.vue`)
- `src/lib/utils.ts` (`cn`, used by `ui/*` primitives)
- `src/styles/global.css` (Tailwind v4 CSS & light/dark theme variables)
- Fonts/icons in `public/` (`Geist-Variable.woff2`, `GeistMono-Variable.woff2`, favicons)

### Routing / Entry
- Standalone Astro entry page `src/pages/index.astro` (adapted from `src/layouts/BaseLayout.astro` / `ToolPage.astro` to mount `MidiPanel.vue` directly with `midi-inspector` `meta`, light/dark theme toggle, and footer attribution link).

## 3. MIDI Parser
- **Custom pure-TypeScript SMF parser** in `src/tools/midi-inspector/index.ts` (no external MIDI library).
- Used in:
  - `src/components/tool/panels/MidiPanel.vue` (`parseMidi`, `decodeLiveMessage`, `applyControlMeter`, `controllerName`, `durationSeconds`, `formatDivision`, `formatDuration`, `middleCOctave`, `noteCount`, `noteName`, `tempoMap`, `sortedControlMeters`)
  - `src/tools/midi-inspector/index.test.ts`

## 4. Dependency Graph
### Keep
- `astro`, `@astrojs/vue`, `vue`, `vite`
- `tailwindcss`, `@tailwindcss/vite`, `tw-animate-css`, `class-variance-authority`, `clsx`, `tailwind-merge`, `reka-ui`, `@lucide/vue`, `@vueuse/core`
- `geist` (or local `public/fonts/`)
- `typescript`, `@astrojs/check`, `vue-tsc`, `vitest`, `@vue/test-utils`, `happy-dom`

### Drop
- All other ~50+ tool-specific dependencies (`@ffmpeg/*`, `@huggingface/transformers`, `pyodide`, `tesseract.js`, `onnxruntime-web`, `pdf-lib`, `pdfjs-dist`, `sql.js`, `mathjs`, `marked`, `yaml`, `sharp`, `satori`, `@astrojs/sitemap`, etc.)
- `worker/`, `mc-pipeline/`, `training/`, `scripts/`, and all other `src/tools/*` and `src/components/tool/panels/*`

## 5. License & Attribution Requirements
- **License Type:** `MIT License` (`Copyright (c) 2026 Max Hogan`, from `D:\Midi Extractor\Original\tools\LICENSE`).
- **Requirements:**
  - Include `LICENSE` in `REPO` preserving the original MIT copyright and permission notice.
  - Add `README.md` stub with attribution to `pmaxhogan/tools` (Max Hogan, MIT License).
  - Add a visible footer attribution link in the UI.

## 6. Proposed `REPO` Structure
Keep the original `Astro + Vue 3 + Tailwind` structure without rewriting:
```text
D:\Midi Extractor\MidiAnalyzer\midi-analyzer\
├── .gitignore
├── AGENTS.md
├── EXTRACTION_PLAN.md
├── LICENSE
├── README.md
├── astro.config.mjs
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── public/
│   └── fonts/
└── src/
    ├── components/
    │   ├── Toaster.vue
    │   ├── tool/
    │   │   ├── CopyButton.vue
    │   │   ├── ErrorBanner.vue
    │   │   ├── FileDrop.vue
    │   │   └── panels/
    │   │       └── MidiPanel.vue
    │   └── ui/
    │       ├── button/
    │       ├── label/
    │       ├── segmented/
    │       └── switch/
    ├── lib/
    │   ├── carry-input.ts
    │   ├── clipboard.ts
    │   ├── format.ts
    │   ├── stick-to-bottom.ts
    │   ├── toast.ts
    │   └── utils.ts
    ├── pages/
    │   └── index.astro
    ├── styles/
    │   └── global.css
    └── tools/
        ├── types.ts
        └── midi-inspector/
            ├── index.ts
            ├── index.test.ts
            └── meta.ts
```

## 7. Risks
- **Node version:** `Original` targets Node `>=26.0.0`. If the local environment has an older Node version, `astro` / `vite` / `vitest` versions may need compatible ranges or verification.
- **Hidden internal imports:** `ui/*`, `Toaster.vue`, or `carry-input.ts` may import additional helpers from `src/lib/` or `src/components/ui/` that must be traced during Step B.
- **Tailwind v4 theme tokens:** `MidiPanel.vue` and `ui/*` rely on custom CSS variables in `src/styles/global.css`; those tokens must be preserved for light/dark mode parity.
