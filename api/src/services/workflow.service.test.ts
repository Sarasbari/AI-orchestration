import { describe, expect, it } from 'vitest';
import { NodeType, LLMProvider } from '@ai-orchestration/shared';
import { validateDag } from './workflow.service';

const node = (id: string) => ({
  id,
  label: id,
  type: NodeType.LLM_TASK,
  position: { x: 0, y: 0 },
  config: { provider: LLMProvider.GROQ, model: 'test', promptTemplate: 'test' },
});

describe('validateDag', () => {
  it('rejects a self-loop', () => {
    expect(() => validateDag({ nodes: [node('a')], edges: [{ id: 'e', source: 'a', target: 'a' }] })).toThrow('Self-loop');
  });

  it('rejects a two-node cycle', () => {
    expect(() => validateDag({ nodes: [node('a'), node('b')], edges: [{ id: 'ab', source: 'a', target: 'b' }, { id: 'ba', source: 'b', target: 'a' }] })).toThrow('Cyclic dependency');
  });

  it('rejects a cycle in a disconnected subgraph', () => {
    expect(() => validateDag({ nodes: [node('root'), node('a'), node('b')], edges: [{ id: 'ab', source: 'a', target: 'b' }, { id: 'ba', source: 'b', target: 'a' }] })).toThrow('Cyclic dependency');
  });

  it('rejects dangling edge references', () => {
    expect(() => validateDag({ nodes: [node('a')], edges: [{ id: 'missing', source: 'a', target: 'missing' }] })).toThrow('Edge target node not found');
  });
});
