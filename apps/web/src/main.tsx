import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient, type Session } from "@supabase/supabase-js";
import { ArrowLeft, ArrowRight, Bot, LogIn, Send, Sparkles, X } from "lucide-react";
import "./styles.css";

const slideCount = 37;
const apiUrl = import.meta.env.VITE_API_URL || "";
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

type Message = { role: "user" | "assistant"; content: string; citations?: number[] };

function SlideViewer() {
  const [slide, setSlide] = useState(1);
  const [chatOpen, setChatOpen] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Ask me about the deck. I’ll answer from its slides and point you to the source.", citations: [1] }
  ]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") setSlide((n) => Math.min(slideCount, n + 1));
      if (event.key === "ArrowLeft") setSlide((n) => Math.max(1, n - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthenticated(Boolean(data.session)); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => { setSession(nextSession); setAuthenticated(Boolean(nextSession)); });
    return () => listener.subscription.unsubscribe();
  }, []);

  const slideSrc = `/slides/slide-${String(slide).padStart(2, "0")}.png`;
  const progress = useMemo(() => `${String(slide).padStart(2, "0")} / ${String(slideCount).padStart(2, "0")}`, [slide]);

  async function ask() {
    const question = draft.trim();
    if (!question || busy) return;
    if (!authenticated) { setMessages((m) => [...m, { role: "assistant", content: "Sign in before chatting about the deck." }]); return; }
    setDraft(""); setBusy(true); setMessages((m) => [...m, { role: "user", content: question }]);
    try {
      if (!apiUrl) throw new Error("local-demo");
      const response = await fetch(`${apiUrl}/api/chat/stream`, { method: "POST", headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) }, body: JSON.stringify({ question, slideNumber: slide }) });
      if (!response.ok) throw new Error("Chat request failed");
      const reader = response.body?.getReader(); if (!reader) throw new Error("Streaming unavailable");
      const decoder = new TextDecoder(); let buffer = ""; let answer = ""; const citations: number[] = [];
      while (true) { const { done, value } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); const events = buffer.split("\n\n"); buffer = events.pop() || ""; for (const event of events) { const dataLine = event.split("\n").find((line) => line.startsWith("data: ")); if (!dataLine) continue; const data = JSON.parse(dataLine.slice(6)); if (event.includes("event: token")) answer += data.value; if (event.includes("event: citation")) citations.push(data.citation.slideNumber); } }
      setMessages((m) => [...m, { role: "assistant", content: answer, citations }]);
    } catch {
      setMessages((m) => [...m, { role: "assistant", content: "This local preview has no API configured yet. Set VITE_API_URL to connect the deck-only assistant." }]);
    } finally { setBusy(false); }
  }

  async function signInWithEmail(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !email) return;
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    setAuthMessage(error ? error.message : "Check your inbox for a sign-in link.");
  }

  return <div className="app-shell">
    <header className="topbar"><div><p className="kicker">A-Levels for Agents</p><h1>Learn the shape of agentic work.</h1></div><button className="auth-button" onClick={() => { if (authenticated && supabase) supabase.auth.signOut(); else setAuthOpen(true); }}><LogIn size={17} />{authenticated ? "Sign out" : "Sign in to chat"}</button></header>
    <main className="workspace">
      <section className="viewer-panel" aria-label="Slide viewer">
        <div className="slide-meta"><span>Slide {progress}</span><span className="meta-note">Use ← → to move through the deck</span></div>
        <div className="slide-stage"><img src={slideSrc} alt={`A-Levels for Agents slide ${slide} of ${slideCount}`} /></div>
        <div className="slide-controls"><button className="control" onClick={() => setSlide((n) => Math.max(1, n - 1))} disabled={slide === 1} aria-label="Previous slide"><ArrowLeft size={18} /> Previous</button><div className="progress-track" aria-hidden="true"><span style={{ width: `${(slide / slideCount) * 100}%` }} /></div><button className="control" onClick={() => setSlide((n) => Math.min(slideCount, n + 1))} disabled={slide === slideCount} aria-label="Next slide">Next <ArrowRight size={18} /></button></div>
      </section>
      <aside className={`chat-panel ${chatOpen ? "is-open" : ""}`} aria-label="Deck assistant">
        <div className="chat-header"><div><span className="assistant-mark"><Bot size={18} /></span><div><p className="kicker">Deck assistant</p><h2>Ask the slides</h2></div></div><button className="icon-button" onClick={() => setChatOpen(false)} aria-label="Close assistant"><X size={18} /></button></div>
        <div className="chat-context"><Sparkles size={15} /> Context: slide {slide}</div>
        <div className="messages">{messages.map((message, i) => <div className={`message ${message.role}`} key={i}><p>{message.content}</p>{message.citations?.length ? <div className="citations">{message.citations.map((n) => <button key={n} onClick={() => setSlide(n)}>Source: slide {n}</button>)}</div> : null}</div>)}{busy && <div className="message assistant"><p className="typing">Thinking from the deck…</p></div>}</div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(); }}><label className="sr-only" htmlFor="question">Ask about the deck</label><textarea id="question" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={authenticated ? "Ask about this deck…" : "Sign in to ask a question"} disabled={!authenticated || busy} rows={2} /><button className="send-button" type="submit" disabled={!authenticated || busy || !draft.trim()} aria-label="Send question"><Send size={17} /></button></form>
      </aside>
    </main>
    {!chatOpen && <button className="floating-chat" onClick={() => setChatOpen(true)}><Bot size={18} /> Open assistant</button>}
    {authOpen && <div className="auth-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false); }}><section className="auth-card" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="icon-button auth-close" onClick={() => setAuthOpen(false)} aria-label="Close sign in"><X size={18} /></button><p className="kicker">Authenticated deck chat</p><h2 id="auth-title">Sign in to ask the slides.</h2>{supabase ? <><form onSubmit={signInWithEmail} className="auth-form"><label htmlFor="email">Email address</label><input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required /><button className="auth-submit" type="submit">Email me a sign-in link</button></form><button className="oauth-button" onClick={() => supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } })}>Continue with Google</button>{authMessage && <p className="auth-message" role="status">{authMessage}</p>}</> : <p className="auth-message">Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable Supabase Auth in this local build.</p>}</section></div>}
    <footer><span>37 original slides</span><span>Deck-only answers · authenticated chat</span></footer>
  </div>;
}

createRoot(document.getElementById("root")!).render(<React.StrictMode><SlideViewer /></React.StrictMode>);
