import { LLMProvider } from '@ai-orchestration/shared';

// Suggestions only: providers enable different models per account and retire
// models over time, so the UI intentionally keeps the field editable.
export const providerModels: Record<LLMProvider, string[]> = {
  // Verified against the configured Groq account on 2026-09-20. Keep this
  // list editable in the UI because providers enable/retire models per account.
  [LLMProvider.GROQ]: ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'openai/gpt-oss-safeguard-20b'],
  [LLMProvider.GEMINI]: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
};

export function modelListId(provider: LLMProvider): string {
  return `models-for-${provider}`;
}
