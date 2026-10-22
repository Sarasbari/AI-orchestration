import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearGeminiModelCache, getGeminiModels } from './provider.service';

const originalKey = process.env.GEMINI_API_KEY;

afterEach(() => {
  clearGeminiModelCache();
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
});

describe('getGeminiModels', () => {
  it('paginates and returns only models that support generateContent', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [
          { name: 'models/gemini-valid', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-embed', supportedGenerationMethods: ['embedContent'] },
        ],
        nextPageToken: 'next-page',
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        models: [{ name: 'models/gemini-second', supportedGenerationMethods: ['generateContent'] }],
      })));

    await expect(getGeminiModels(fetchImpl as unknown as typeof fetch)).resolves.toEqual(['gemini-second', 'gemini-valid']);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[1][0])).toContain('pageToken=next-page');
  });

  it('caches the verified model list for subsequent requests', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      models: [{ name: 'models/gemini-valid', supportedGenerationMethods: ['generateContent'] }],
    })));

    await getGeminiModels(fetchImpl as unknown as typeof fetch);
    await getGeminiModels(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports a clear configuration error when Gemini is unavailable', async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(getGeminiModels()).rejects.toMatchObject({ message: expect.stringContaining('Gemini is not configured'), statusCode: 503 });
  });
});
