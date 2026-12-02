const required = {
  api: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "OPENAI_CHAT_MODEL", "OPENAI_EMBEDDING_MODEL"],
  telegram: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET"],
  web: ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_API_URL"]
};
const mode = process.argv[2] || "all";
const groups = mode === "all" ? Object.keys(required) : [mode];
let missing = 0;
for (const group of groups) {
  if (!required[group]) { console.error(`Unknown environment group: ${group}`); process.exitCode = 2; continue; }
  const absent = required[group].filter((key) => !process.env[key]);
  if (absent.length) { console.log(`${group}: missing ${absent.join(", ")}`); missing += absent.length; }
  else console.log(`${group}: ready`);
}
if (missing) { console.log(`\n${missing} required value(s) are missing. Copy the relevant .env.example into your local environment or configure them in Vercel.`); process.exitCode = 1; }
