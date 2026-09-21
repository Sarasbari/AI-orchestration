import { Server as SocketIOServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import { logger } from '../utils/logger';
import { SOCKET_EVENTS } from '@ai-orchestration/shared';
import { queryOne } from '../models/db';

let ioInstance: SocketIOServer | null = null;

export function initSocketServer(io: SocketIOServer): void {
  ioInstance = io;

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const secret = process.env.JWT_SECRET;
    if (!token || !secret) return next(new Error('Authentication required'));
    try { socket.data.user = jwt.verify(token, secret, { algorithms: ['HS256'] }) as { userId: string }; next(); }
    catch { next(new Error('Invalid access token')); }
  });

  io.on('connection', (socket) => {
    logger.info(`Socket connected: ${socket.id}`);

    // Join a specific DAG run room for real-time updates
    socket.on(SOCKET_EVENTS.JOIN_RUN_ROOM, async (runId: string) => {
      const authorized = await queryOne<{ id: string }>(
        `SELECT r.id FROM dag_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.id = $1 AND w.user_id = $2`,
        [runId, socket.data.user.userId],
      );
      if (!authorized) return socket.emit('error', { message: 'Run not found' });
      socket.join(`run:${runId}`);
      logger.info(`Socket ${socket.id} joined room run:${runId}`);
    });

    // Leave a DAG run room
    socket.on(SOCKET_EVENTS.LEAVE_RUN_ROOM, (runId: string) => {
      socket.leave(`run:${runId}`);
      logger.info(`Socket ${socket.id} left room run:${runId}`);
    });

    socket.on('disconnect', (reason) => {
      logger.info(`Socket disconnected: ${socket.id} — ${reason}`);
    });
  });

  logger.info('Socket.IO server initialized');
}

export function getIO(): SocketIOServer {
  if (!ioInstance) {
    throw new Error('Socket.IO not initialized — call initSocketServer first');
  }
  return ioInstance;
}

// Emit helpers — used by execution service
export function emitNodeStatusChanged(
  dagRunId: string,
  payload: { nodeId: string; status: string; startedAt?: string; finishedAt?: string; error?: string | null },
): void {
  getIO().to(`run:${dagRunId}`).emit(SOCKET_EVENTS.NODE_STATUS_CHANGED, {
    dagRunId,
    ...payload,
  });
}

export function emitRunStatusChanged(
  dagRunId: string,
  payload: { status: string; finishedAt?: string },
): void {
  getIO().to(`run:${dagRunId}`).emit(SOCKET_EVENTS.RUN_STATUS_CHANGED, {
    dagRunId,
    ...payload,
  });
}

export function emitNodeOutputReady(
  dagRunId: string,
  payload: { nodeId: string; output: Record<string, unknown> },
): void {
  getIO().to(`run:${dagRunId}`).emit(SOCKET_EVENTS.NODE_OUTPUT_READY, {
    dagRunId,
    ...payload,
  });
}
