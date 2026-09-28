import { Router, Request, Response, NextFunction } from 'express';
import { authenticateToken } from '../middleware/auth.middleware';
import { startRun, getRun, getNodeRun, onNodeComplete, onNodeFailed, resolveApproval, cancelRun, listRuns } from '../services/execution.service';
import { validateBody, startRunSchema, workerCompleteSchema, workerFailSchema } from '../middleware/validation.middleware';
import { executeToolForRun, getToolsForRun } from '../services/tool.service';

export const runRouter = Router();

// Worker callbacks use a separate shared secret; all user routes require JWT.
runRouter.use((req, res, next) => {
  const internal = /\/nodes\/[^/]+\/(complete|fail)$/.test(req.path)
    || /\/nodes\/[^/]+\/tools(?:\/[^/]+\/execute)?$/.test(req.path);
  if (!internal) return authenticateToken(req, res, next);
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || req.header('x-internal-api-secret') !== secret) return res.status(401).json({ error: 'Invalid worker credential' });
  next();
});

// ==========================================
// POST /api/workflows/:workflowId/runs
// ==========================================
runRouter.post(
  '/workflows/:workflowId/runs',
  validateBody(startRunSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const run = await startRun(req.user!.userId, req.params.workflowId as string, req.body);
      res.status(201).json(run);
    } catch (err) {
      next(err);
    }
  },
);

runRouter.post('/runs/:runId/nodes/:nodeId/tools/:toolId/execute', async (req, res, next) => {
  try { res.json(await executeToolForRun(req.params.runId, req.params.nodeId, req.params.toolId, req.body)); } catch (err) { next(err); }
});
runRouter.get('/runs/:runId/nodes/:nodeId/tools', async (req, res, next) => {
  try { res.json(await getToolsForRun(req.params.runId, req.params.nodeId)); } catch (err) { next(err); }
});

// ==========================================
// GET /api/runs/:runId
// ==========================================
runRouter.get('/runs', async (req, res, next) => {
  try { res.json(await listRuns(req.user!.userId)); } catch (err) { next(err); }
});

runRouter.get(
  '/runs/:runId',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const run = await getRun(req.user!.userId, req.params.runId as string);
      res.json(run);
    } catch (err) {
      next(err);
    }
  },
);

runRouter.post('/runs/:runId/cancel', async (req, res, next) => {
  try { await cancelRun(req.user!.userId, req.params.runId as string); res.status(204).send(); } catch (err) { next(err); }
});

runRouter.get('/runs/:runId/nodes/:nodeId', async (req, res, next) => {
  try { res.json(await getNodeRun(req.user!.userId, req.params.runId as string, req.params.nodeId as string)); } catch (err) { next(err); }
});

runRouter.post('/runs/:runId/nodes/:nodeId/approve', async (req, res, next) => {
  try { await resolveApproval(req.user!.userId, req.params.runId as string, req.params.nodeId as string, true); res.status(204).send(); } catch (err) { next(err); }
});

runRouter.post('/runs/:runId/nodes/:nodeId/reject', async (req, res, next) => {
  try { await resolveApproval(req.user!.userId, req.params.runId as string, req.params.nodeId as string, false); res.status(204).send(); } catch (err) { next(err); }
});

// ==========================================
// Internal Webhook Routes (from Workers)
// For a production system these would be protected by an internal secret
// ==========================================

runRouter.post(
  '/runs/:runId/nodes/:nodeId/complete',
  validateBody(workerCompleteSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await onNodeComplete(req.params.runId as string, req.body.workflowId, req.params.nodeId as string, req.body.output, Number(req.body.attemptsMade) || 0);
      res.json({ message: 'Node marked as complete' });
    } catch (err) {
      next(err);
    }
  },
);

runRouter.post(
  '/runs/:runId/nodes/:nodeId/fail',
  validateBody(workerFailSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await onNodeFailed(req.params.runId as string, req.params.nodeId as string, req.body.error, Number(req.body.attemptsMade) || 0);
      res.json({ message: 'Node marked as failed' });
    } catch (err) {
      next(err);
    }
  },
);
