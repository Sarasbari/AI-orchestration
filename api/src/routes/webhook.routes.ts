import { Router } from 'express';
import { authenticateToken } from '../middleware/auth.middleware';
import { createWebhook, receiveWebhook } from '../services/webhook.service';

export const webhookManagementRouter = Router();
webhookManagementRouter.post('/workflows/:workflowId/webhook', authenticateToken, async (req, res, next) => {
  try { res.status(201).json(await createWebhook(req.user!.userId, req.params.workflowId as string)); } catch (error) { next(error); }
});

export const publicWebhookRouter = Router();
publicWebhookRouter.post('/webhooks/:endpointId', async (req, res, next) => {
  try {
    const result = await receiveWebhook(req.params.endpointId as string, req.header('x-ai-orch-signature'), req.header('idempotency-key'), req.body);
    res.status(result.duplicate ? 200 : 202).json(result);
  } catch (error) { next(error); }
});
