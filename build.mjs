import { build } from "esbuild";
import { readFileSync } from "node:fs";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
await build({
  entryPoints: ["src/index.js"], outfile: "vibeTogether.js", bundle: true, format: "iife", target: "chrome111", charset: "utf8",
  minifySyntax: true, minifyWhitespace: true, legalComments: "inline",
  loader: { ".css": "text" }, define: { __VERSION__: JSON.stringify(version) },
  banner: { js: `// VibeTogether v${version} - https://github.com/proskilah/vibe-together - MIT\n// Built from src/. Includes PeerJS (MIT, https://peerjs.com). Interface based on CoListen by Sermyyy (MIT).` },
});
