import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

// Railway Functions accept one <=96 KB source file. Compress static public
// assets at build time; decode once at startup, never fetch executable UI code.
const folder = new URL("../demo/msg-attendance/", import.meta.url);
const types = {
  "index.html": "text/html; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "styles.css": "text/css; charset=utf-8",
  "query.js": "text/javascript; charset=utf-8",
  "msg_attendance.schema.json": "application/json; charset=utf-8",
  "collection_coverage.json": "application/json; charset=utf-8",
  "README.md": "text/plain; charset=utf-8",
};
const encoded = text => JSON.stringify(gzipSync(text, { level: 9 }).toString("base64"));
let source = 'import { gunzipSync } from "node:zlib";\nconst decode = value => gunzipSync(Buffer.from(value,"base64")).toString("utf8");\n';
source += `export const systemMap = decode(${encoded(await readFile(new URL("system-map.html", import.meta.url)))});\n`;
source += `export const slides = decode(${encoded(await readFile(new URL("../slides/index.html", import.meta.url)))});\n`;
source += "export const attendanceAssets = {\n";
for (const [name, contentType] of Object.entries(types)) {
  source += `${JSON.stringify(name)}:{body:decode(${encoded(await readFile(new URL(name, folder)))}),contentType:${JSON.stringify(contentType)}},\n`;
}
source += "};\n";
await writeFile(new URL("web-assets.generated.js", import.meta.url), source);
console.log("Generated compressed public web assets (" + Buffer.byteLength(source) + " bytes).");
