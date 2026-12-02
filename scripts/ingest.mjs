import fs from "node:fs/promises";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const slideDir = path.join(root, "apps/web/public/slides");
const files = (await fs.readdir(slideDir)).filter((file) => file.endsWith(".png")).sort();
const manifest = files.map((file, index) => ({ slideNumber: index + 1, assetPath: `/slides/${file}`, ocrText: "", visualDescription: "Original deck slide", searchableText: "", deckVersion: "v1" }));
await fs.writeFile(path.join(root, "content/metadata/slides.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Indexed ${manifest.length} slides. Add OCR, descriptions, embeddings, and Supabase credentials to complete ingestion.`);
