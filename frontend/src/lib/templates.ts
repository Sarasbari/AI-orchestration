import { LLMProvider, NodeType, type CreateWorkflowRequest } from '@ai-orchestration/shared';

export type TemplateId = 'summarizer' | 'review' | 'router';

export const workflowTemplates: Array<{ id: TemplateId; name: string; description: string }> = [
  { id: 'summarizer', name: 'Text Summarizer', description: 'Turn pasted text into a concise, structured summary.' },
  { id: 'review', name: 'Review & Approve', description: 'Analyze content, pause for human approval, then prepare the final response.' },
  { id: 'router', name: 'Conditional Router', description: 'Classify text and route it through an explicit conditional branch.' },
];

const llm = (id: string, label: string, x: number, y: number, provider: LLMProvider, model: string, promptTemplate: string) => ({
  id, label, type: NodeType.LLM_TASK, position: { x, y },
  config: { provider, model, promptTemplate, temperature: 0.2, maxTokens: 1024 },
});

export function createTemplate(id: TemplateId, provider: LLMProvider, model: string): CreateWorkflowRequest {
  if (id === 'summarizer') {
    return { name: 'Text Summarizer', description: 'Provider-backed starter workflow.', definition: {
      nodes: [llm('summarize', 'Summarize text', 260, 160, provider, model, 'Summarize the following text in 3 concise bullet points.\n\n{{input.text}}')], edges: [],
    }};
  }
  if (id === 'review') {
    return { name: 'Review & Approve', description: 'Analyze, request human approval, and produce a final response.', definition: {
      nodes: [
        llm('analyze', 'Analyze request', 260, 80, provider, model, 'Analyze this request. Identify risks and a recommended response.\n\n{{input.text}}'),
        { id: 'approval', label: 'Human approval', type: NodeType.APPROVAL, position: { x: 260, y: 280 }, config: { message: 'Review the analysis and approve the final response.', instructions: 'Approve only when the analysis is accurate and safe.', timeoutMinutes: 60 } },
        llm('finalize', 'Write final response', 260, 480, provider, model, 'Write a clear final response for this request:\n{{input.text}}\n\nThe reviewer has approved the analysis: {{approval.approved}}'),
      ],
      edges: [{ id: 'analyze-approval', source: 'analyze', target: 'approval' }, { id: 'approval-finalize', source: 'approval', target: 'finalize' }],
    }};
  }
  return { name: 'Conditional Router', description: 'Classify text and route it to the matching response branch.', definition: {
    nodes: [
      llm('classify', 'Classify request', 320, 40, provider, model, 'Classify the following request. Reply with exactly one word: support or sales.\n\n{{input.text}}'),
      { id: 'route', label: 'Route by classification', type: NodeType.CONDITIONAL, position: { x: 320, y: 230 }, config: { description: 'Routes the classifier output to support or sales.' } },
      llm('support', 'Support response', 100, 450, provider, model, 'Create a helpful support response for:\n{{input.text}}'),
      llm('sales', 'Sales response', 540, 450, provider, model, 'Create a concise sales response for:\n{{input.text}}'),
    ],
    edges: [
      { id: 'classify-route', source: 'classify', target: 'route' },
      { id: 'route-support', source: 'route', target: 'support', condition: { field: 'classify.text', operator: 'contains', value: 'support' } },
      { id: 'route-sales', source: 'route', target: 'sales', condition: { field: 'classify.text', operator: 'contains', value: 'sales' } },
    ],
  }};
}
