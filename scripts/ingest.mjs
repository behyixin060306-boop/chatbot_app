import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import AdmZip from "adm-zip";
import { createWorker } from "tesseract.js";
import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(import.meta.dirname, "../apps/api/.env") });

const root = path.resolve(import.meta.dirname, "..");
const pptxPath = process.env.PPTX_PATH || process.argv[2];
if (!pptxPath) throw new Error("Provide PPTX_PATH or pass the .pptx path as the first argument.");
const deckVersion = process.env.DECK_VERSION || "v1";
const assetDir = path.join(root, "apps/web/public/slides");
const metadataDir = path.join(root, "content/metadata");
await fs.mkdir(assetDir, { recursive: true }); await fs.mkdir(metadataDir, { recursive: true });
const pptx = await fs.readFile(pptxPath);
const sourceSha256 = crypto.createHash("sha256").update(pptx).digest("hex");
const zip = new AdmZip(pptx);
const media = zip.getEntries().filter((entry) => /^ppt\/media\/image-(\d+)-1\.png$/i.test(entry.entryName)).sort((a, b) => Number(a.entryName.match(/image-(\d+)-1/i)[1]) - Number(b.entryName.match(/image-(\d+)-1/i)[1]));
if (!media.length) throw new Error("No image-based slides were found in the PPTX.");
const worker = await createWorker("eng"); const slides = []; const fullText = [];
try {
  for (let index = 0; index < media.length; index += 1) {
    const slideNumber = index + 1; const assetName = `slide-${String(slideNumber).padStart(2, "0")}.png`; const image = media[index].getData();
    await fs.writeFile(path.join(assetDir, assetName), image);
    const result = await worker.recognize(image); const ocrText = result.data.text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
    slides.push({ slideNumber, assetPath: `/slides/${assetName}`, ocrText, visualDescription: "Original deck artwork", searchableText: ocrText, deckVersion });
    fullText.push(`SLIDE ${slideNumber}\n${ocrText || "[No readable text detected]"}`); console.log(`OCR ${slideNumber}/${media.length}`);
  }
} finally { await worker.terminate(); }
await fs.writeFile(path.join(metadataDir, "agent-a-levels.txt"), `Agent A-Levels\nDeck version: ${deckVersion}\nSource SHA-256: ${sourceSha256}\n\n${fullText.join("\n\n")}\n`, "utf8");
await fs.writeFile(path.join(metadataDir, "slides.json"), `${JSON.stringify(slides, null, 2)}\n`);
const chunkSize = Number(process.env.CHUNK_SIZE || 900); const overlap = Number(process.env.CHUNK_OVERLAP || 180); const chunks = [];
for (const slide of slides) { const text = slide.ocrText || "[No readable text detected]"; let start = 0; let chunkIndex = 0; while (start < text.length) { const end = Math.min(text.length, start + chunkSize); chunks.push({ chunkId: `${deckVersion}-slide-${slide.slideNumber}-${chunkIndex}`, deckVersion, slideNumber: slide.slideNumber, chunkIndex, content: text.slice(start, end), sourcePath: slide.assetPath }); if (end === text.length) break; start = Math.max(0, end - overlap); chunkIndex += 1; } }
await fs.writeFile(path.join(metadataDir, "chunks.json"), `${JSON.stringify(chunks, null, 2)}\n`);
if (!process.env.OPENAI_API_KEY || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) { console.log(`Wrote OCR text and ${chunks.length} overlapping chunks. Set OPENAI_API_KEY, SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY to embed and upsert them.`); process.exit(0); }
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY }); const model = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small"; const embeddings = [];
for (let index = 0; index < chunks.length; index += 100) { const batch = chunks.slice(index, index + 100); const response = await openai.embeddings.create({ model, input: batch.map((chunk) => `${chunk.content}\nSource slide: ${chunk.slideNumber}`) }); embeddings.push(...response.data.sort((a, b) => a.index - b.index).map((item) => item.embedding)); console.log(`Embedded ${Math.min(index + 100, chunks.length)}/${chunks.length}`); }
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY); const { error: versionError } = await supabase.from("deck_versions").upsert({ version: deckVersion, source_sha256: sourceSha256 }, { onConflict: "version" }); if (versionError) throw versionError;
const rows = chunks.map((chunk, index) => ({ chunk_id: chunk.chunkId, deck_version: chunk.deckVersion, source_sha256: sourceSha256, slide_number: chunk.slideNumber, chunk_index: chunk.chunkIndex, source_path: chunk.sourcePath, content: chunk.content, embedding: embeddings[index], embedding_model: model }));
for (let index = 0; index < rows.length; index += 100) { const { error } = await supabase.from("content_chunks").upsert(rows.slice(index, index + 100), { onConflict: "chunk_id" }); if (error) throw error; }
console.log(`Embedded and upserted ${rows.length} chunks into Supabase.`);
