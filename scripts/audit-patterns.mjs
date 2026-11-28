import fs from "node:fs";
import path from "node:path";

const ROOT = "src";
const results = { statusWrites: [], urlHash: [], silentCatch: [], rangeSingle: [] };

function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(f.name)) {
      const c = fs.readFileSync(p, "utf8");
      const lines = c.split(/\r?\n/);
      lines.forEach((l, i) => {
        if (p.includes("api") && /updateArticle|bulkUpdateStatus|typedUpdate\(|\.update\(/.test(l)) {
          const ctx = lines.slice(i, i + 6).join(" ");
          if (/status:\s*["'`]/.test(ctx)) results.statusWrites.push(`${p}:${i + 1} ${l.trim().slice(0, 90)}`);
        }
        if (/url_hash/.test(l)) results.urlHash.push(`${p}:${i + 1} ${l.trim().slice(0, 90)}`);
        if (p.includes("api") && /\.catch\(\s*\(\s*\)\s*=>\s*(\{\s*\}|null|undefined|\[\])\s*\)/.test(l)) {
          results.silentCatch.push(`${p}:${i + 1} ${l.trim().slice(0, 90)}`);
        }
        if (/\.range\(0\s*,\s*(9\d\d|999|1\d{3})\)/.test(l)) results.rangeSingle.push(`${p}:${i + 1} ${l.trim().slice(0, 90)}`);
      });
    }
  }
}

walk(ROOT);
for (const [k, v] of Object.entries(results)) {
  console.log(`====${k} (${v.length})====`);
  for (const line of v.slice(0, 40)) console.log("  " + line);
}
