// Amazon Bedrock access (Converse API) with per-user and global spend limits.
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { kvIncr, kvCount } from "./_store.js";
import { isProd } from "./_config.js";

// Prices: USD per 1K tokens, on-demand standard tier, ap-south-1 (AWS Price List API, Nov 2026).
export const MODELS = {
  "deepseek-v3.2": {
    id: "deepseek.v3.2", label: "DeepSeek V3.2", best: "Copilot chat, troubleshooting",
    inPer1k: 0.00074, outPer1k: 0.00222, maxTokens: 1200,
  },
  "gpt-oss-120b": {
    id: "openai.gpt-oss-120b-1:0", label: "GPT OSS 120B", best: "Planning, analysis, breaking work into steps",
    inPer1k: 0.00018, outPer1k: 0.00071, maxTokens: 2500, // reasoning model: needs headroom for its thinking tokens
  },
  "qwen3-32b": {
    id: "qwen.qwen3-32b-v1:0", label: "Qwen3 32B", best: "Technical drafts: Terraform, Docker, Kubernetes, CLI",
    inPer1k: 0.00018, outPer1k: 0.00071, maxTokens: 1500,
  },
  "nova-lite": {
    id: "apac.amazon.nova-lite-v1:0", label: "Amazon Nova Lite", best: "Fast, low-cost summaries",
    inPer1k: 0.000071, outPer1k: 0.000284, maxTokens: 1000,
  },
};
export const DEFAULT_COPILOT_MODEL = "deepseek-v3.2";
export const isModel = (key) => Object.hasOwn(MODELS, key);
export const modelCatalog = () => Object.entries(MODELS).map(([key, m]) => ({ key, label: m.label, best: m.best, inPer1k: m.inPer1k, outPer1k: m.outPer1k }));

const MICRO = 1_000_000; // counters store micro-USD integers
const userDailyLimit = () => Number(process.env.AI_USER_DAILY_LIMIT_USD || 1);
const globalMonthlyLimit = () => Number(process.env.AI_GLOBAL_MONTHLY_LIMIT_USD || 20);
const day = () => new Date().toISOString().slice(0, 10);
const month = () => new Date().toISOString().slice(0, 7);
const userKey = (userId) => `usage:user:${userId}:${day()}`;
const globalKey = () => `usage:global:${month()}`;

/** Local/test only: AI spend limit set to 0 means "AI off" (the sanitized test server does this). */
export const aiDisabled = () => !isProd() && userDailyLimit() <= 0;
export class LimitError extends Error {
  constructor(message) { super(message); this.name = "LimitError"; }
}

export async function usageSummary(userId) {
  const [todayMicro, monthMicro] = await Promise.all([kvCount(userKey(userId)), kvCount(globalKey())]);
  return {
    todayUsd: todayMicro / MICRO,
    dailyLimitUsd: userDailyLimit(),
    platformMonthUsd: monthMicro / MICRO,
    platformMonthlyLimitUsd: globalMonthlyLimit(),
  };
}

export async function checkLimits(userId) {
  const u = await usageSummary(userId);
  if (u.todayUsd >= u.dailyLimitUsd) throw new LimitError(`Daily AI limit of $${u.dailyLimitUsd.toFixed(2)} reached. It resets at 00:00 UTC.`);
  if (u.platformMonthUsd >= u.platformMonthlyLimitUsd) throw new LimitError("The platform's monthly AI budget is used up. Contact the administrator.");
}

async function recordSpend(userId, costUsd) {
  const micro = Math.max(1, Math.round(costUsd * MICRO));
  await Promise.all([kvIncr(userKey(userId), 2 * 86400, micro), kvIncr(globalKey(), 40 * 86400, micro)]);
}

let client = null;
const bedrock = () => (client ??= new BedrockRuntimeClient({
  region: process.env.BEDROCK_REGION || "ap-south-1",
  maxAttempts: 3,
  retryMode: "adaptive",
}));

// Some models wrap their reasoning in <think> tags inside the text; never show that to users.
const clean = (text) => text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "").trim();

/**
 * Calls a model with the Converse API, enforcing spend limits and recording cost.
 * messages: [{ role: "user"|"assistant", text }]
 * Tool use (agent loop): pass `rawMessages` (Converse-format messages with content blocks) and `toolConfig`.
 * The result then also has `content` (reasoning blocks removed) and `toolUses` [{ toolUseId, name, input }].
 */
export async function converse({ userId, modelKey, system, messages, rawMessages, toolConfig, maxTokens, temperature = 0.4 }) {
  const model = MODELS[modelKey];
  if (!model) throw new Error(`Unknown model: ${modelKey}`);
  await checkLimits(userId);
  const started = Date.now();
  const out = await bedrock().send(new ConverseCommand({
    modelId: model.id,
    system: system ? [{ text: system }] : undefined,
    messages: rawMessages || messages.map((m) => ({ role: m.role, content: [{ text: m.text }] })),
    toolConfig: toolConfig || undefined,
    inferenceConfig: { maxTokens: Math.min(maxTokens || model.maxTokens, model.maxTokens), temperature },
  }));
  // GPT-OSS returns reasoningContent blocks: never shown, never sent back.
  const blocks = (out.output?.message?.content || []).filter((b) => !b.reasoningContent);
  const text = clean(blocks.filter((b) => typeof b.text === "string").map((b) => b.text).join("\n"));
  const toolUses = blocks.filter((b) => b.toolUse).map((b) => ({ toolUseId: b.toolUse.toolUseId, name: b.toolUse.name, input: b.toolUse.input ?? {} }));
  const inputTokens = out.usage?.inputTokens || 0;
  const outputTokens = out.usage?.outputTokens || 0;
  const costUsd = (inputTokens / 1000) * model.inPer1k + (outputTokens / 1000) * model.outPer1k;
  await recordSpend(userId, costUsd);
  if (!text && !toolUses.length) {
    const reason = out.stopReason === "max_tokens" ? "The model ran out of output tokens before answering." : "The model returned an empty answer.";
    const err = new Error(reason);
    err.usage = { inputTokens, outputTokens, costUsd };
    throw err;
  }
  return {
    text, model: modelKey, inputTokens, outputTokens, costUsd,
    latencyMs: out.metrics?.latencyMs ?? Date.now() - started, stopReason: out.stopReason,
    ...(toolConfig ? { content: blocks.map((b) => (b.text !== undefined ? { text: b.text } : b.toolUse ? { toolUse: b.toolUse } : null)).filter(Boolean), toolUses } : {}),
  };
}
/** Maps SDK errors to user-safe messages. */
export function aiErrorMessage(e) {
  if (e instanceof LimitError) return e.message;
  if (e.name === "ThrottlingException") return "The AI service is busy. Try again in a moment.";
  if (e.name === "AccessDeniedException") return "AI access is not enabled for this model.";
  if (e.name === "ValidationException") return "The AI request was rejected. Try a shorter input.";
  if (e.name === "ModelTimeoutException") return "The AI model took too long. Try again.";
  return e.message && !e.$metadata ? e.message : "The AI request failed. Try again.";
}
