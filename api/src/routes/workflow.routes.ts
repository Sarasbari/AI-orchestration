import { Router, Request, Response, NextFunction } from 'express';
import { authenticateToken } from '../middleware/auth.middleware';
import { validateBody, createWorkflowSchema, updateWorkflowSchema } from '../middleware/validation.middleware';
import { createWorkflow, listWorkflows, getWorkflow, updateWorkflow, deleteWorkflow, listWorkflowVersions, publishWorkflow } from '../services/workflow.service';

export const workflowRouter = Router();

// All workflow routes require authentication
workflowRouter.use(authenticateToken);

// ==========================================
// POST /api/workflows
// ==========================================
workflowRouter.post(
  '/',
  validateBody(createWorkflowSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // req.user is guaranteed to be set by authenticateToken
      const workflow = await createWorkflow(req.user!.userId, req.body);
      res.status(201).json(workflow);
    } catch (err) {
      next(err);
    }
  },
);

// ==========================================
// GET /api/workflows
// ==========================================
workflowRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workflows = await listWorkflows(req.user!.userId);
      res.json(workflows);
    } catch (err) {
      next(err);
    }
  },
);

workflowRouter.get('/:id/versions', async (req, res, next) => {
  try { res.json(await listWorkflowVersions(req.user!.userId, req.params.id as string)); } catch (err) { next(err); }
});

workflowRouter.post('/:id/publish', async (req, res, next) => {
  try { res.status(201).json(await publishWorkflow(req.user!.userId, req.params.id as string)); } catch (err) { next(err); }
});

// ==========================================
// GET /api/workflows/:id
// ==========================================
workflowRouter.get(
  '/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workflow = await getWorkflow(req.user!.userId, req.params.id as string);
      res.json(workflow);
    } catch (err) {
      next(err);
    }
  },
);

// ==========================================
// PUT /api/workflows/:id
// ==========================================
workflowRouter.put(
  '/:id',
  validateBody(updateWorkflowSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workflow = await updateWorkflow(req.user!.userId, req.params.id as string, req.body);
      res.json(workflow);
    } catch (err) {
      next(err);
    }
  },
);

// ==========================================
// DELETE /api/workflows/:id
// ==========================================
workflowRouter.delete(
  '/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await deleteWorkflow(req.user!.userId, req.params.id as string);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
);

