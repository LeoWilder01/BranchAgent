/**
 * Unified AI client — supports Anthropic and OpenRouter.
 *
 * Both providers are accessed through Vite dev-server proxies to avoid CORS:
 *   Anthropic   →  /api/anthropic   →  https://api.anthropic.com
 *   OpenRouter  →  /api/openrouter  →  https://openrouter.ai/api
 *
 * OpenRouter is OpenAI-API-compatible, so any model available on
 * https://openrouter.ai/models can be used (e.g. "minimax/minimax-m1").
 */

import { ClaudeMessage } from './contextRouter';

export type Provider = 'anthropic' | 'openrouter';

/** Default model per provider. */
export const DEFAULT_MODELS: Record<Provider, string> = {
  anthropic: 'claude-haiku-4-5-20251001',
  openrouter: 'minimax/minimax-m1',
};

const MAX_TOKENS = 1024;

// ── Anthropic Messages API ────────────────────────────────────────────────────

async function callAnthropic(
  messages: ClaudeMessage[],
  apiKey: string,
  model: string,
): Promise<string> {
  const res = await fetch('/api/anthropic/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model, max_tokens: MAX_TOKENS, messages }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(`Anthropic ${res.status}: ${err}`);
  }

  const data = await res.json();
  const text: string = data?.content?.[0]?.text ?? '';
  if (!text) throw new Error('Empty response from Anthropic.');
  return text;
}

// ── OpenRouter (OpenAI-compatible) ───────────────────────────────────────────

async function callOpenRouter(
  messages: ClaudeMessage[],
  apiKey: string,
  model: string,
): Promise<string> {
  const res = await fetch('/api/openrouter/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      // OpenRouter recommends these headers for attribution
      'HTTP-Referer': window.location.origin,
      'X-Title': 'TreeAgent',
    },
    body: JSON.stringify({ model, max_tokens: MAX_TOKENS, messages }),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText);
    throw new Error(`OpenRouter ${res.status}: ${err}`);
  }

  const data = await res.json();
  const text: string = data?.choices?.[0]?.message?.content ?? '';
  if (!text) throw new Error('Empty response from OpenRouter.');
  return text;
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function callAI(
  messages: ClaudeMessage[],
  apiKey: string,
  provider: Provider,
  model: string,
): Promise<string> {
  if (!apiKey.trim()) {
    throw new Error('Please enter an API key in the top bar first.');
  }
  if (!model.trim()) {
    throw new Error('Please specify a model in the top bar.');
  }

  if (provider === 'anthropic') return callAnthropic(messages, apiKey, model);
  if (provider === 'openrouter') return callOpenRouter(messages, apiKey, model);
  throw new Error(`Unknown provider: ${provider}`);
}

// Legacy alias kept for any future convenience
export { callAI as callClaude };
