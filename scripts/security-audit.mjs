import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const ignored = new Set([".git", "node_modules", ".gradle", "build", "dist"]);
const textExtensions = new Set([".js", ".mjs", ".html", ".css", ".xml", ".json", ".sql", ".md", ".yml", ".yaml", ".gradle", ".properties", ".webmanifest", ".svg"]);
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (textExtensions.has(path.extname(entry.name).toLowerCase()) || entry.name === ".env.example") files.push(full);
  }
}
walk(root);

const findings = [];
let lineCount = 0;
let htmlCount = 0;
let cssCount = 0;
let jsCount = 0;
let innerHtmlSites = 0;
for (const file of files) {
  const relative = path.relative(root, file).replaceAll(path.sep, "/");
  const source = fs.readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/);
  lineCount += lines.length;
  if (relative.endsWith(".html")) htmlCount += 1;
  if (relative.endsWith(".css")) cssCount += 1;
  if (relative.endsWith(".js") || relative.endsWith(".mjs")) jsCount += 1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/(?:href|src|formaction)\s*=\s*["']\s*javascript:/i.test(line)) {
      findings.push({ file: relative, line: i + 1, type: "javascript-url" });
    }
    if (/\beval\s*\(|new\s+Function\s*\(|document\.write\s*\(/.test(line)) {
      findings.push({ file: relative, line: i + 1, type: "dynamic-code-execution" });
    }
    if (/\b(?:API[_-]?KEY|AUTH[_-]?SECRET|PASSWORD|TOKEN)\s*[:=]\s*["'][^"']{16,}["']/i.test(line)) {
      findings.push({ file: relative, line: i + 1, type: "possible-hardcoded-secret" });
    }
    if (/target\s*=\s*["']_blank["']/i.test(line) && !/rel\s*=\s*["'][^"']*(?:noopener|noreferrer)/i.test(line)) {
      findings.push({ file: relative, line: i + 1, type: "new-window-without-noopener" });
    }
    if (/\.innerHTML\s*=|\.insertAdjacentHTML\s*\(/.test(line)) innerHtmlSites += 1;
  }

  if (relative.endsWith(".css") && (source.match(/{/g) || []).length !== (source.match(/}/g) || []).length) {
    findings.push({ file: relative, line: 1, type: "unbalanced-css-braces" });
  }
}

const assetRefs = [];
for (const file of files.filter(x => x.endsWith(".html"))) {
  const source = fs.readFileSync(file, "utf8");
  const relative = path.relative(root, file).replaceAll(path.sep, "/");
  for (const match of source.matchAll(/<(?:a|img|script|link)\b[^>]*\b(?:href|src)=["'](\/[^"'?#]*)/gi)) {
    const target = match[1];
    if (target.startsWith("/api/") || target === "/") continue;
    const resolved = path.join(root, target.replace(/^\//, ""));
    if (!fs.existsSync(resolved)) findings.push({ file: relative, line: source.slice(0, match.index).split(/\r?\n/).length, type: "missing-local-resource", target });
    else assetRefs.push(target);
  }
}

console.log(JSON.stringify({
  files_scanned: files.length,
  total_lines_scanned: lineCount,
  html_files: htmlCount,
  css_files: cssCount,
  javascript_files: jsCount,
  dynamic_html_insertion_sites_found: innerHtmlSites,
  local_resource_references_checked: assetRefs.length,
  findings
}, null, 2));

if (findings.length) process.exit(1);
console.log("Repository static security inventory passed.");
