import { describe, expect, it } from 'vitest';
import { NODE_STATUS_UPDATE_SQL, DISPATCH_READY_SQL } from './execution.service';

describe('node status persistence query', () => {
  it('uses the PostgreSQL enum consistently for every status comparison', () => {
    expect(NODE_STATUS_UPDATE_SQL).toContain('status=$3::node_status');
    expect(NODE_STATUS_UPDATE_SQL).toContain("$3::node_status IN ('success'::node_status,'failed'::node_status,'skipped'::node_status)");
    expect(NODE_STATUS_UPDATE_SQL).toContain("status NOT IN ('success'::node_status,'failed'::node_status,'skipped'::node_status,'cancelled'::node_status)");
  });
});

describe('scheduler dispatch query', () => {
  it('locks only dag_runs (OF r) to avoid locking nullable LEFT JOIN rows', () => {
    expect(DISPATCH_READY_SQL).toContain('FOR UPDATE OF r');
    expect(DISPATCH_READY_SQL).not.toMatch(/FOR UPDATE(?! OF)/);
  });

  it('preserves the LEFT JOIN for legacy runs without a published version', () => {
    expect(DISPATCH_READY_SQL).toContain('LEFT JOIN workflow_versions');
    expect(DISPATCH_READY_SQL).toContain('COALESCE(v.definition,w.definition)');
  });
});
