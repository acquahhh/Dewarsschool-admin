import { createServerFn } from "@tanstack/react-start";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const LetterInput = z.object({
  letter_type: z.enum(["employment", "appointment", "promotion", "warning", "termination", "payslip"]),
  recipient_name: z.string().min(1).max(200),
  context: z.string().min(1).max(4000),
});

const MessageInput = z.object({
  tone: z.enum(["formal", "friendly", "urgent"]).default("formal"),
  audience: z.string().max(120),
  topic: z.string().min(1).max(2000),
});

// Drafting assistant backed by the Claude API. Set ANTHROPIC_API_KEY on the server
// (e.g. `wrangler secret put ANTHROPIC_API_KEY`). It is never sent to the browser.
async function draft(system: string, user: string) {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("Drafting assistant is not configured. Set ANTHROPIC_API_KEY on the server.");
  }
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  try {
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "low" },
      // If the model declines, the API retries on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: user }],
    });
    if (res.stop_reason === "refusal") {
      throw new Error("The assistant could not draft this. Please rephrase the details.");
    }
    return res.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("\n")
      .trim();
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) throw new Error("Too many requests. Try again shortly.");
    if (err instanceof Anthropic.AuthenticationError) throw new Error("Drafting assistant key is invalid.");
    if (err instanceof Anthropic.APIError) throw new Error(`Drafting assistant error (${err.status}).`);
    throw err;
  }
}

export const generateLetter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => LetterInput.parse(d))
  .handler(async ({ data }) => {
    const system = `You are the HR officer at Dewar's School (motto: "Truth & Virtue"). Draft professional, concise letters in official school letterhead style. Use British English. Include date, recipient, subject line, body, and "Yours sincerely, The Administrator, Dewar's School". Return only the letter text.`;
    const user = `Letter type: ${data.letter_type}\nRecipient: ${data.recipient_name}\nContext / details:\n${data.context}`;
    return { content: await draft(system, user) };
  });

export const draftMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => MessageInput.parse(d))
  .handler(async ({ data }) => {
    const system = `You draft school communication for Dewar's School. Keep messages short, clear, and ${data.tone}. Sign off as "Dewar's School". Return only the message text.`;
    const user = `Audience: ${data.audience}\nTopic: ${data.topic}`;
    return { content: await draft(system, user) };
  });
