import { Workflow, CreateWorkflowRequest, ApiTool, Credential, WorkflowVersion, RunSummary } from '@ai-orchestration/shared';

const API_BASE = `${(import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_API_URL || window.location.origin}/api`;

async function fetchAuth(url: string, options: RequestInit = {}) {
  const token = localStorage.getItem('token');
  const headers = new Headers(options.headers || {});
  
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  headers.set('Content-Type', 'application/json');

  let res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && url !== '/auth/refresh' && token) {
    try {
      const refresh = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (refresh.ok) {
        const refreshed = await refresh.json();
        localStorage.setItem('token', refreshed.accessToken);
        headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
        res = await fetch(`${API_BASE}${url}`, { ...options, headers, credentials: 'include' });
      } else {
        localStorage.removeItem('token');
      }
    } catch {
      localStorage.removeItem('token');
    }
  }

  if (!res.ok) {
    let message = `API Error: ${res.statusText}`;
    try {
      const body = await res.json();
      const issuesText = Array.isArray(body?.error?.details?.issues)
        ? body.error.details.issues.map((i: { message: string }) => i.message).join(', ')
        : null;
      message = issuesText || body?.error?.message || body?.message || body?.error || message;
    } catch {
      // Non-JSON response
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined;
  return res.json();
}

function parseErrorResponse(body: any, fallback: string): string {
  if (!body) return fallback;
  const issuesText = Array.isArray(body?.error?.details?.issues)
    ? body.error.details.issues.map((i: { message: string }) => i.message).join(', ')
    : null;
  return issuesText || body?.error?.message || body?.message || (typeof body?.error === 'string' ? body.error : null) || fallback;
}

export const api = {
  auth: {
    login: async (email: string, password: string) => {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        credentials: 'include',
      });
      if (!res.ok) {
        let msg = 'Login failed';
        try {
          const body = await res.json();
          msg = parseErrorResponse(body, 'Invalid email or password');
        } catch {}
        throw new Error(msg);
      }
      const data = await res.json();
      localStorage.setItem('token', data.accessToken);
      return data;
    },
    register: async (email: string, password: string) => {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        credentials: 'include',
      });
      if (!res.ok) {
        let msg = 'Registration failed';
        try {
          const body = await res.json();
          msg = parseErrorResponse(body, 'Registration failed');
        } catch {}
        throw new Error(msg);
      }
      const data = await res.json();
      localStorage.setItem('token', data.accessToken);
      return data;
    },
    logout: () => {
      localStorage.removeItem('token');
    }
  },
  workflows: {
    list: () => fetchAuth('/workflows') as Promise<Workflow[]>,
    get: (id: string) => fetchAuth(`/workflows/${id}`) as Promise<Workflow>,
    create: (data: CreateWorkflowRequest) => fetchAuth('/workflows', {
      method: 'POST',
      body: JSON.stringify(data)
    }) as Promise<Workflow>,
    update: (id: string, data: Partial<CreateWorkflowRequest>) => fetchAuth(`/workflows/${id}`, { method: 'PUT', body: JSON.stringify(data) }) as Promise<Workflow>,
    remove: (id: string) => fetchAuth(`/workflows/${id}`, { method: 'DELETE' }),
    versions: (id: string) => fetchAuth(`/workflows/${id}/versions`) as Promise<WorkflowVersion[]>,
    publish: (id: string) => fetchAuth(`/workflows/${id}/publish`, { method: 'POST' }) as Promise<WorkflowVersion>,
  },
  tools: {
    list: () => fetchAuth('/tools') as Promise<ApiTool[]>,
    create: (data: { name: string; description: string; url: string; method: ApiTool['method']; inputSchema: Record<string, unknown>; credentialId?: string | null }) => fetchAuth('/tools', { method: 'POST', body: JSON.stringify(data) }) as Promise<ApiTool>,
    remove: (id: string) => fetchAuth(`/tools/${id}`, { method: 'DELETE' }),
  },
  credentials: {
    list: () => fetchAuth('/credentials') as Promise<Credential[]>,
    create: (data: { name: string; value: string }) => fetchAuth('/credentials', { method: 'POST', body: JSON.stringify(data) }) as Promise<Credential>,
    remove: (id: string) => fetchAuth(`/credentials/${id}`, { method: 'DELETE' }),
  },
  providers: {
    geminiModels: async (): Promise<string[]> => {
      const response = await fetchAuth('/providers/gemini/models') as { models: string[] };
      return response.models;
    },
  },
  webhooks: {
    create: (workflowId: string) => fetchAuth(`/workflows/${workflowId}/webhook`, { method: 'POST' }) as Promise<{ id: string; secret: string; version: number }>,
  },
  runs: {
    list: () => fetchAuth('/runs') as Promise<RunSummary[]>,
    start: (workflowId: string, input: Record<string, unknown> = {}) => fetchAuth(`/workflows/${workflowId}/runs`, {
      method: 'POST', body: JSON.stringify(input)
    }),
    get: (_workflowId: string, runId: string) => fetchAuth(`/runs/${runId}`),
    approve: (runId: string, nodeId: string) => fetchAuth(`/runs/${runId}/nodes/${nodeId}/approve`, { method: 'POST' }),
    reject: (runId: string, nodeId: string) => fetchAuth(`/runs/${runId}/nodes/${nodeId}/reject`, { method: 'POST' }),
    cancel: (runId: string) => fetchAuth(`/runs/${runId}/cancel`, { method: 'POST' }),
  }
};
