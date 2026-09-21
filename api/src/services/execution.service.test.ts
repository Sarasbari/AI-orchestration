import { describe, expect, it } from 'vitest';
import { NODE_STATUS_UPDATE_SQL } from './execution.service';

describe('node status persistence query', () => {
  it('uses the PostgreSQL enum consistently for every status comparison', () => {
    expect(NODE_STATUS_UPDATE_SQL).toContain('status=$3::node_status');
    expect(NODE_STATUS_UPDATE_SQL).toContain("$3::node_status IN ('success'::node_status,'failed'::node_status,'skipped'::node_status)");
    expect(NODE_STATUS_UPDATE_SQL).toContain("status NOT IN ('success'::node_status,'failed'::node_status,'skipped'::node_status)");
  });
});
