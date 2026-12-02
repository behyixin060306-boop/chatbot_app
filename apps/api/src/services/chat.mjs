import { createClient } from "@supabase/supabase-js";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";

export function configured() { return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.OPENAI_API_KEY); }

export async function groundedAnswer(question, slideNumber) {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const embeddings = new OpenAIEmbeddings({ model: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small" });
  const [queryEmbedding] = await embeddings.embedDocuments([question]);
  const { data: matches, error } = await supabase.rpc("match_slides", { query_embedding: queryEmbedding, match_count: 5 });
  if (error) throw error;
  const context = (matches || []).map((item) => `Slide ${item.slide_number}: ${item.ocr_text}\nVisual: ${item.visual_description}`).join("\n\n");
  if (!context) return { answer: "That question is not covered by the deck, so I won't guess.", citations: [] };
  const model = new ChatOpenAI({ model: process.env.OPENAI_CHAT_MODEL || "gpt-6-luna", temperature: 0 });
  const response = await model.invoke([
    ["system", "Answer only from the supplied slide context. If it is insufficient, say so. Cite source slides in the form [Slide N]. Never add outside facts."],
    ["human", `Current slide: ${slideNumber || "unknown"}\nQuestion: ${question}\n\nDeck context:\n${context}`]
  ]);
  const citations = [...String(response.content).matchAll(/\[Slide (\d+)\]/g)].map((match) => ({ slideNumber: Number(match[1]), reason: "Cited in answer" }));
  return { answer: String(response.content), citations };
}
