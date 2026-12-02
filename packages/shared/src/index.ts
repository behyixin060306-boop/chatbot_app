export type SlideRecord = {
  slideNumber: number;
  assetPath: string;
  ocrText: string;
  visualDescription: string;
  searchableText: string;
  deckVersion: string;
};

export type Citation = { slideNumber: number; reason?: string; excerpt?: string };
export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; citations?: Citation[]; createdAt: string };
export type Conversation = { id: string; userId: string; title: string; messages: ChatMessage[]; updatedAt: string };
export type ConversationSummary = { id: string; summary: string; updatedAt: string };
export type SseEvent =
  | { type: "token"; value: string }
  | { type: "citation"; citation: Citation }
  | { type: "complete"; messageId: string }
  | { type: "error"; code: string; message: string };
export type ApiErrorCode = "UNAUTHENTICATED" | "INVALID_REQUEST" | "RATE_LIMITED" | "DECK_ONLY" | "INTERNAL";
export type TelegramCommand = "/start" | "/help" | "/slides" | "/slide" | "/ask";

export const slideCount = 37;
