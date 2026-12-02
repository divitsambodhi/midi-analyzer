import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { createHash } from "node:crypto";

const root = "dist";
const html = readFileSync(join(root, "index.html"), "utf8");
const exceptions = new Set([
  "https://github.com/pmaxhogan/tools",
  "http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink",
  "http://www.w3.org/XML/1998/namespace", "http://www.w3.org/1998/Math/MathML",
]);
let bytes = 0;
let files = 0;
for (const name of readdirSync(root, { recursive: true })) {
  const full = join(root, name);
  if (!statSync(full).isFile()) continue;
  const content = readFileSync(full);
  bytes += content.length;
  files++;
  if (/\.map$|^\.env(?:\.|$)|\.(?:pem|key)$/i.test(basename(name))) throw Error("Private or debug artifact: " + name);
  const text = content.toString("utf8");
  if (/tools\.maxhogan\.dev|\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|requestMIDIAccess|WebMIDI|live.monitor|google-analytics|googletagmanager|D:[\\/]|sourceMappingURL=/i.test(text))
    throw Error("Forbidden build content: " + relative(root, full));
  if (!/\.(?:html|css|js|mjs|svg)$/i.test(name)) continue;
  const code = text.replace(/\/\*![\s\S]*?\*\//g, "");
  for (const [url] of code.matchAll(/https?:\/\/[^\s"'<>\x60)]+/g)) {
    // Vue embeds an error-documentation identifier; it is never requested.
    if (!exceptions.has(url) && !url.startsWith("https://vuejs.org/error-reference/"))
      throw Error("Unexpected URL in " + name + ": " + url);
  }
}
console.log(files + " files, " + bytes + " bytes. Distribution scan passed.");
for (const tag of ["script","style"]) {
  const blocks = html.matchAll(new RegExp("<"+tag+"\\b([^>]*)>([\\s\\S]*?)</"+tag+">","gi"));
  const hashes = new Set();
  for (const [,attrs,body] of blocks) {
    if (body && !/\bsrc=/.test(attrs)) hashes.add("'sha256-"+createHash("sha256").update(body.replace(/\r\n/g,"\n")).digest("base64")+"'");
  }
  console.log(tag+"-src 'self' "+[...hashes].join(" "));
}
