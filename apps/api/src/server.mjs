import "dotenv/config";
import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { groundedAnswer, configured } from "./services/chat.mjs";

const app = express();
app.use(cors());
app.use(express.json({ limit: "32kb" }));
const requestBuckets = new Map();
const localConversations = new Map();
function rateLimit(key, limit = 20, windowMs = 60_000) { const now = Date.now(); const bucket = requestBuckets.get(key) || { started: now, count: 0 }; if (now - bucket.started > windowMs) { bucket.started = now; bucket.count = 0; } bucket.count += 1; requestBuckets.set(key, bucket); return bucket.count <= limit; }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const manifestPath = path.join(root, "content/metadata/slides.json");
const fallbackSlides = Array.from({ length: 37 }, (_, index) => ({ slideNumber: index + 1, assetPath: `/slides/slide-${String(index + 1).padStart(2, "0")}.png`, ocrText: "", visualDescription: "Original deck slide", searchableText: "", deckVersion: "v1" }));

async function slides() { try { return JSON.parse(await fs.readFile(manifestPath, "utf8")); } catch { return fallbackSlides; } }
function auth(req) { return req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : null; }
function findCitations(question, items) { const q = question.toLowerCase(); const scored = items.map((item) => ({ item, score: (item.searchableText || "").toLowerCase().split(/\s+/).filter((word) => word.length > 3 && q.includes(word)).length })).sort((a,b) => b.score-a.score); return scored.slice(0, 3).filter((x) => x.score > 0).map(({item}) => ({ slideNumber: item.slideNumber, reason: "Relevant slide content" })); }
async function telegramSend(chatId, text) { if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is not configured"); const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }) }); if (!response.ok) throw new Error(`Telegram sendMessage failed: ${response.status} ${await response.text()}`); }
async function telegramReply(update) { const message = update?.message; const chatId = message?.chat?.id; const text = typeof message?.text === "string" ? message.text.trim() : ""; if (!chatId) return;
  if (text === "/start" || text === "/help") return telegramSend(chatId, "A-Levels for Agents deck assistant. Send any question and I’ll search the deck automatically. /slides and /slide <number> are optional.");
  if (text === "/slides") return telegramSend(chatId, "This deck contains 37 slides. Use /slide <number> to focus on one.");
  const slideMatch = text.match(/^\/slide\s+(\d+)$/i); if (slideMatch) { const number = Number(slideMatch[1]); return telegramSend(chatId, number >= 1 && number <= 37 ? `Slide ${number}: https://agent-a-levels-web.vercel.app/?slide=${number}` : "Choose a slide number from 1 to 37."); }
  const question = text.replace(/^\/ask\s*/i, "").trim();
  if (question) {
    if (!configured()) return telegramSend(chatId, "The deck assistant is not configured yet.");
    const result = await groundedAnswer(question);
    const citations = result.citations?.length ? `\n\nSources: ${[...new Set(result.citations.map((citation) => `Slide ${citation.slideNumber}`))].join(", ")}` : "";
    return telegramSend(chatId, `${result.answer}${citations}`);
  }
  return telegramSend(chatId, "Send any question about the deck and I’ll search it automatically.");
}

app.get("/health", (_req, res) => res.json({ ok: true, service: "agent-a-levels-api" }));
app.get("/api/slides", async (_req, res) => res.json({ slides: await slides() }));
app.get("/api/conversations", (req, res) => {
  const user = auth(req); if (!user) return res.status(401).json({ code: "UNAUTHENTICATED" });
  res.json({ conversations: [...localConversations.values()].filter((item) => item.userId === user).map(({ messages, ...item }) => item) });
});
app.delete("/api/conversations/:id", (req, res) => {
  const user = auth(req); const item = localConversations.get(req.params.id);
  if (!user) return res.status(401).json({ code: "UNAUTHENTICATED" });
  if (!item || item.userId !== user) return res.status(404).json({ code: "NOT_FOUND" });
  localConversations.delete(req.params.id); res.status(204).end();
});
app.post("/api/chat", async (req, res) => {
  if (!auth(req)) return res.status(401).json({ code: "UNAUTHENTICATED", message: "Sign in before chatting." });
  if (!rateLimit(`chat:${auth(req)}`)) return res.status(429).json({ code: "RATE_LIMITED", message: "Please wait before asking another question." });
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question) return res.status(400).json({ code: "INVALID_REQUEST", message: "A question is required." });
  const items = await slides(); const citations = findCitations(question, items);
  if (!citations.length) return res.json({ answer: "That question is not covered by the deck, so I won't guess. Try asking about a specific slide or concept shown in the presentation.", citations: [] });
  if (configured()) {
    try { return res.json(await groundedAnswer(question, req.body?.slideNumber)); } catch (error) { console.error(error); }
  }
  const answer = `This local API scaffold found relevant material in slide${citations.length > 1 ? "s" : ""} ${citations.map((c) => c.slideNumber).join(", ")}. Configure LangChain/OpenAI and Supabase services to generate the grounded answer.`;
  const conversationId = req.body?.conversationId || crypto.randomUUID(); const previous = localConversations.get(conversationId) || { id: conversationId, userId: auth(req), title: question.slice(0, 60), messages: [], updatedAt: new Date().toISOString() };
  previous.messages.push({ role: "user", content: question }, { role: "assistant", content: answer, citations }); previous.updatedAt = new Date().toISOString(); localConversations.set(conversationId, previous);
  res.json({ answer, citations, conversationId });
});
app.post("/api/chat/stream", async (req, res) => {
  if (!auth(req)) return res.status(401).json({ code: "UNAUTHENTICATED" });
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question) return res.status(400).json({ code: "INVALID_REQUEST" });
  const items = await slides(); const citations = findCitations(question, items);
  const answer = citations.length ? `Relevant material appears on slide${citations.length > 1 ? "s" : ""} ${citations.map((c) => c.slideNumber).join(", ")}.` : "That question is not covered by the deck, so I won't guess.";
  res.setHeader("Content-Type", "text/event-stream"); res.setHeader("Cache-Control", "no-cache"); res.setHeader("Connection", "keep-alive");
  res.write(`event: token\ndata: ${JSON.stringify({ value: answer })}\n\n`); for (const citation of citations) res.write(`event: citation\ndata: ${JSON.stringify({ citation })}\n\n`); res.write(`event: complete\ndata: ${JSON.stringify({ messageId: crypto.randomUUID() })}\n\n`); res.end();
});
app.post("/api/telegram/webhook", async (req, res) => { const expected = process.env.TELEGRAM_WEBHOOK_SECRET; if (!expected || req.headers["x-telegram-bot-api-secret-token"] !== expected) return res.status(401).json({ code: "UNAUTHENTICATED" }); const telegramUser = req.body?.message?.from?.id ?? "unknown"; if (!rateLimit(`telegram:${telegramUser}`, 10)) return res.status(429).json({ code: "RATE_LIMITED" }); try { await telegramReply(req.body); res.status(200).json({ ok: true, updateId: req.body?.update_id ?? crypto.randomUUID() }); } catch (error) { console.error("Telegram reply failed", error); res.status(200).json({ ok: true, updateId: req.body?.update_id ?? crypto.randomUUID(), replyError: "send_failed" }); } });
export default app;
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) { const port = Number(process.env.PORT || 8787); app.listen(port, () => console.log(`API listening on ${port}`)); }
