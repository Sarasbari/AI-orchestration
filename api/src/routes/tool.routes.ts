import { Router } from 'express';
import { authenticateToken } from '../middleware/auth.middleware';
import { apiToolSchema, credentialSchema, validateBody } from '../middleware/validation.middleware';
import { createCredential, createTool, deleteCredential, deleteTool, executeToolForRun, listCredentials, listTools } from '../services/tool.service';

export const toolRouter = Router();

toolRouter.get('/credentials', authenticateToken, async (req, res, next) => {
  try { res.json(await listCredentials(req.user!.userId)); } catch (error) { next(error); }
});
toolRouter.post('/credentials', authenticateToken, validateBody(credentialSchema), async (req, res, next) => {
  try { res.status(201).json(await createCredential(req.user!.userId, req.body)); } catch (error) { next(error); }
});
toolRouter.delete('/credentials/:id', authenticateToken, async (req, res, next) => {
  try { await deleteCredential(req.user!.userId, req.params.id as string); res.status(204).send(); } catch (error) { next(error); }
});

toolRouter.get('/tools', authenticateToken, async (req, res, next) => {
  try { res.json(await listTools(req.user!.userId)); } catch (error) { next(error); }
});
toolRouter.post('/tools', authenticateToken, validateBody(apiToolSchema), async (req, res, next) => {
  try { res.status(201).json(await createTool(req.user!.userId, req.body)); } catch (error) { next(error); }
});
toolRouter.delete('/tools/:id', authenticateToken, async (req, res, next) => {
  try { await deleteTool(req.user!.userId, req.params.id as string); res.status(204).send(); } catch (error) { next(error); }
});

// This endpoint is deliberately not mounted with browser authentication. It is
// reached only through the internal worker callback guard in run.routes.ts.
export const internalToolRouter = Router();
internalToolRouter.post('/runs/:runId/nodes/:nodeId/tools/:toolId/execute', async (req, res, next) => {
  try { res.json(await executeToolForRun(req.params.runId, req.params.nodeId, req.params.toolId, req.body)); } catch (error) { next(error); }
});
