import { useEffect, useState } from 'react';
import { api } from '../lib/api';

export function useGeminiModels(enabled: boolean) {
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) {
      setModels([]);
      setLoading(false);
      setError('');
      return;
    }

    let active = true;
    setLoading(true);
    setError('');
    api.providers.geminiModels()
      .then(nextModels => { if (active) setModels(nextModels); })
      .catch((err: Error) => { if (active) setError(err.message || 'Unable to load Gemini models.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled]);

  return { models, loading, error };
}
