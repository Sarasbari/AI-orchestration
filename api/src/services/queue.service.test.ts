import { describe, expect, it } from 'vitest';
import { createExecutionJobId } from './queue.service';

describe('createExecutionJobId', () => {
  it('is deterministic, unique per run/node pair, and Redis-safe', () => {
    const first = createExecutionJobId('run:one', 'node:one');
    expect(first).toBe(createExecutionJobId('run:one', 'node:one'));
    expect(first).not.toBe(createExecutionJobId('run:one', 'node:two'));
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toContain(':');
  });
});
