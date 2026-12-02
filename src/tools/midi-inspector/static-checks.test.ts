import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe("Static privacy and storage checks", () => {
  it("contains no network calls, analytics, or unapproved external URLs in dist/", () => {
    const distDir = join(REPO_ROOT, "dist");
    if (!existsSync(distDir)) return;

    const files = walkFiles(distDir).filter((f) => /\.(html|js|mjs|css)$/i.test(f));
    expect(files.length).toBeGreaterThan(0);

    const allowedUrls = new Set([
      "https://github.com/pmaxhogan/tools",
      "http://www.w3.org/2000/svg",
      "http://www.w3.org/1999/xlink",
      "http://www.w3.org/XML/1998/namespace",
      "http://www.w3.org/1998/Math/MathML",
    ]);

    for (const file of files) {
      let content = readFileSync(file, "utf8");
      if (/\.css$/i.test(file)) {
        // Ignore Tailwind's MIT license banner comment
        content = content.replace(/^\/\*![^*]*tailwindcss[^*]*\*\//, "");
      }
      expect(content, `${file} must not call XMLHttpRequest`).not.toMatch(/\bXMLHttpRequest\b/);
      expect(content, `${file} must not use WebSocket`).not.toMatch(/\bWebSocket\b/);
      expect(content, `${file} must not use sendBeacon`).not.toMatch(/\bsendBeacon\b/);
      expect(content, `${file} must not call window.fetch or fetch(`).not.toMatch(/\bfetch\s*\(/);

      const urls = content.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [];
      for (const url of urls) {
        const clean = url.replace(/[.,;]+$/, "");
        const isVueErrRef = clean.startsWith("https://vuejs.org/error-reference/");
        expect(
          allowedUrls.has(clean) || isVueErrRef,
          `Unexpected external URL ${clean} in ${file}`,
        ).toBe(true);
      }
    }
  });

  it("uses localStorage only in src/pages/index.astro theme toggle inside try/catch", () => {
    const srcFiles = walkFiles(join(REPO_ROOT, "src")).filter(
      (f) => !/\.(test|spec)\.[jt]s$/i.test(f),
    );
    const hits: string[] = [];
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      if (/\blocalStorage\b/.test(codeOnly)) {
        hits.push(file);
        expect(file.replace(/\\/g, "/")).toMatch(/src\/pages\/index\.astro$/);
        // Verify each localStorage call is wrapped in try { ... }
        const matches = [...codeOnly.matchAll(/localStorage\.(get|set)Item/g)];
        expect(matches.length).toBe(2);
        for (const m of matches) {
          const idx = m.index ?? 0;
          const preceding = codeOnly.slice(Math.max(0, idx - 120), idx);
          expect(preceding).toMatch(/try\s*\{/);
        }
      }
    }
    expect(hits).toHaveLength(1);
  });
});
