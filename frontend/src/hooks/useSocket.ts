import { useEffect, useState, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { SOCKET_EVENTS } from '@ai-orchestration/shared';

// For Vite proxies, just hitting root / will get proxied or we specify full URL
// Usually with vite proxy set up, socket.io-client default connects to the host 
const SOCKET_URL = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_WS_URL || window.location.origin;

export function useSocket(runId?: string) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [events, setEvents] = useState<any[]>([]);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    // Initialize socket connection
    const socketInstance = io(SOCKET_URL, {
      path: '/socket.io',
      transports: ['websocket', 'polling'], // Ensure we can upgrade to websocket
      auth: { token: localStorage.getItem('token') },
    });

    socketRef.current = socketInstance;

    socketInstance.on('connect', () => {
      setIsConnected(true);
      if (runId) {
        socketInstance.emit(SOCKET_EVENTS.JOIN_RUN_ROOM, runId);
      }
    });

    socketInstance.on('disconnect', () => {
      setIsConnected(false);
    });

    // Event listeners for Run Status
    socketInstance.on(SOCKET_EVENTS.RUN_STATUS_CHANGED, (data) => {
      setEvents((prev) => [...prev, { type: 'run_status', data }]);
    });

    socketInstance.on(SOCKET_EVENTS.NODE_STATUS_CHANGED, (data) => {
      setEvents((prev) => [...prev, { type: 'node_status', data }]);
    });

    socketInstance.on(SOCKET_EVENTS.NODE_OUTPUT_READY, (data) => {
      setEvents((prev) => [...prev, { type: 'node_output', data }]);
    });

    setSocket(socketInstance);

    return () => {
      if (runId) {
        socketInstance.emit(SOCKET_EVENTS.LEAVE_RUN_ROOM, runId);
      }
      socketInstance.disconnect();
    };
  }, [runId]);

  return { socket, isConnected, events, clearEvents: () => setEvents([]) };
}
