import { createApiError } from '../middleware/error.middleware';

const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const CACHE_TTL_MS = 5 * 60 * 1000;

type GeminiModel = {
  name?: string;
  supportedGenerationMethods?: string[];
};

type GeminiModelListResponse = {
  models?: GeminiModel[];
  nextPageToken?: string;
};

let geminiModelCache: { models: string[]; expiresAt: number } | null = null;

export function clearGeminiModelCache(): void {
  geminiModelCache = null;
}

export async function getGeminiModels(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  if (geminiModelCache && geminiModelCache.expiresAt > Date.now()) return geminiModelCache.models;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw createApiError('Gemini is not configured. Add GEMINI_API_KEY and restart the API and worker.', 503);

  const models: string[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL(GEMINI_MODELS_URL);
    url.searchParams.set('pageSize', '1000');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    let response: Response;
    try {
      response = await fetchImpl(url, { headers: { 'x-goog-api-key': apiKey } });
    } catch {
      throw createApiError('Unable to load Gemini models. Check the API connection and try again.', 503);
    }
    if (!response.ok) throw createApiError('Unable to load Gemini models. Check GEMINI_API_KEY and try again.', 503);

    const body = await response.json() as GeminiModelListResponse;
    for (const model of body.models || []) {
      if (model.name && model.supportedGenerationMethods?.includes('generateContent')) {
        models.push(model.name.replace(/^models\//, ''));
      }
    }
    pageToken = body.nextPageToken;
  } while (pageToken);

  const uniqueModels = [...new Set(models)].sort();
  geminiModelCache = { models: uniqueModels, expiresAt: Date.now() + CACHE_TTL_MS };
  return uniqueModels;
}
