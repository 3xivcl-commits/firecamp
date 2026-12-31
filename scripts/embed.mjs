// Publication sans envoi d'assets : les fichiers de dist/ sont intégrés au Worker.
// Utile là où un proxy remplace l'en-tête Authorization (l'envoi d'assets utilise son propre jeton temporaire).
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";

const TYPES = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", json: "application/json", webmanifest: "application/manifest+json",
};
rmSync(".embed", { recursive: true, force: true });
mkdirSync(".embed");
const files = readdirSync("dist", { recursive: true }).filter((f) => statSync(`dist/${f}`).isFile());
const imports = [], entries = [];
files.forEach((f, i) => {
  const type = TYPES[f.split(".").pop()];
  if (!type) throw new Error(`Type inconnu : ${f}`);
  cpSync(`dist/${f}`, `.embed/${i}.bin`);
  imports.push(`import f${i} from "./${i}.bin";`);
  entries.push(`  ${JSON.stringify("/" + f)}: [f${i}, ${JSON.stringify(type)}],`);
});
writeFileSync(".embed/index.js", `${imports.join("\n")}
import app from "../src/worker/index.ts";

const files = {
${entries.join("\n")}
};

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return app.fetch(request, env, ctx);
    const path = pathname === "/" ? "/index.html" : pathname;
    const file = Object.hasOwn(files, path) && files[path];
    if (!file) return new Response("Introuvable", { status: 404 });
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
    return new Response(request.method === "HEAD" ? null : file[0], { headers: {
      "content-type": file[1],
      "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : path.endsWith("s.json") ? "public, max-age=86400" : "no-cache",
      "x-content-type-options": "nosniff",
    } });
  },
};
`);
// Même configuration que wrangler.jsonc, sans les assets.
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
delete config.assets;
config.$schema = undefined;
config.main = "index.js";
config.d1_databases[0].migrations_dir = "../migrations";
writeFileSync(".embed/wrangler.json", JSON.stringify(config, null, 2));
