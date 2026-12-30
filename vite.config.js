import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// base:"./" — GitHub Pages(サブパス配信)でも動くよう、アセットを相対パスで参照する
// __BUILD_ID__ — どの版が動いているか画面で確認できるようにする。
// 古いキャッシュのまま動いているのか、直っていないのかを切り分けるため。
const buildId = (process.env.GITHUB_SHA || "").slice(0, 7)
  || new Date().toISOString().slice(0, 16).replace("T", " ");
export default defineConfig({
  base: "./",
  plugins: [react(), {
    name: "yield-offline",
    apply: "build",
    writeBundle({dir}) {
      const out = resolve(dir || "dist");
      const files = ["index.html","manifest.webmanifest","apple-touch-icon.png","icon-192.png","icon-512.png","yen.svg","softbank-chap.mobileconfig","softbank-chap.zip",
        ...readdirSync(resolve(out,"assets")).filter(f=>/\.(js|css|woff2?|png|svg)$/.test(f)).sort().map(f=>"assets/"+f)];
      const hash = createHash("sha256");
      for (const file of [...files,"sw.js"]) hash.update(file).update(readFileSync(resolve(out,file)));
      writeFileSync(resolve(out,"sw.js"), readFileSync("public/sw.js","utf8")
        .replace("__PRECACHE__",JSON.stringify(files)).replace("__REVISION__",hash.digest("hex").slice(0,20)));
    }
  }],
  define: { __BUILD_ID__: JSON.stringify(buildId) },
});
