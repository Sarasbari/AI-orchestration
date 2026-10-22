import { Router } from 'express';
import { authenticateToken } from '../middleware/auth.middleware';
import { getGeminiModels } from '../services/provider.service';

export const providerRouter = Router();

providerRouter.get('/gemini/models', authenticateToken, async (_req, res, next) => {
  try {
    res.json({ models: await getGeminiModels() });
  } catch (error) {
    next(error);
  }
});
