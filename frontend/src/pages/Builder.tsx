import { ReactFlowProvider } from '@xyflow/react';
import { DagCanvas } from '../components/DagCanvas';
import { NodeConfigPanel } from '../components/NodeConfigPanel';
import { RunDialog } from '../components/RunDialog';
import { Play, Save, ArrowLeft } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useWorkflowStore, WorkflowNode } from '../store/workflowStore';
import { NodeType, type CreateWorkflowRequest, type Workflow, type DagNodeDefinition, type ConditionExpression, type AgentTaskConfig, type HttpToolConfig } from '@ai-orchestration/shared';

type BuilderLocationState = { template?: CreateWorkflowRequest };

function validationError(nodes: WorkflowNode[], edges: any[]): string | null {
  if (!nodes.length) return 'Add at least one node before saving or running.';
  for (const node of nodes) {
    if (!node.data.label.trim()) return 'Every node needs a label.';
    if (node.data.type === NodeType.LLM_TASK) {
      const config = node.data.config as any;
      if (!config.model?.trim()) return `Choose a model for "${node.data.label}".`;
      if (!config.promptTemplate?.trim()) return `Add a prompt for "${node.data.label}".`;
    }
    if (node.data.type === NodeType.AGENT_TASK) {
      const config = node.data.config as AgentTaskConfig;
      if (!config.model?.trim() || !config.promptTemplate?.trim() || !config.systemPrompt?.trim()) return `Complete the model, task prompt, and role instructions for "${node.data.label}".`;
      if (config.toolIds?.length && config.provider !== 'groq') return `"${node.data.label}" uses API tools and must use Groq.`;
    }
    if (node.data.type === NodeType.HTTP_TOOL) {
      const config = node.data.config as HttpToolConfig;
      if (!config.toolId) return `Choose an API tool for "${node.data.label}".`;
      if (config.inputTemplate) try { JSON.parse(config.inputTemplate); } catch { return `The API tool input for "${node.data.label}" must be valid JSON.`; }
    }
  }
  for (const edge of edges) {
    const condition = edge.condition as ConditionExpression | undefined;
    if (condition && (!condition.field?.trim() || !condition.operator || (condition.operator !== 'exists' && condition.value === undefined))) return 'Complete or remove every edge condition before running.';
  }
  return null;
}

export function Builder() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { nodes, edges, setNodes, setEdges, reset } = useWorkflowStore();
  const [name, setName] = useState('Untitled workflow');
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [runOpen, setRunOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (!id) {
      const template = (location.state as BuilderLocationState | null)?.template;
      reset(); setWorkflow(null);
      if (template) {
        setName(template.name);
        setNodes(template.definition.nodes.map(node => ({ id: node.id, type: 'customNode', position: node.position, data: { label: node.label, type: node.type, config: node.config } })));
        setEdges(template.definition.edges as any);
        setDirty(true);
      } else { setName('Untitled workflow'); setDirty(false); }
      return;
    }
    api.workflows.get(id).then(current => {
      setWorkflow(current); setName(current.name);
      setNodes(current.definition.nodes.map(node => ({ id: node.id, type: 'customNode', position: node.position, data: { label: node.label, type: node.type, config: node.config } })));
      setEdges(current.definition.edges as any); setDirty(false);
    }).catch(() => navigate('/'));
  }, [id, location.state, navigate, reset, setEdges, setNodes]);

  useEffect(() => { const unsubscribe = useWorkflowStore.subscribe(() => setDirty(true)); return unsubscribe; }, []);

  const buildPayload = (): CreateWorkflowRequest | null => {
    const issue = validationError(nodes as WorkflowNode[], edges);
    if (issue) { setMessage(issue); return null; }
    return { name: name.trim(), definition: { nodes: (nodes as WorkflowNode[]).map(node => ({ id: node.id, label: node.data.label, type: node.data.type, position: node.position, config: node.data.config } as DagNodeDefinition)), edges: edges as any } };
  };

  const save = async (): Promise<Workflow | null> => {
    if (!name.trim()) { setMessage('Enter a workflow name.'); return null; }
    const payload = buildPayload(); if (!payload) return null;
    setSaving(true); setMessage('');
    try { const saved = workflow ? await api.workflows.update(workflow.id, payload) : await api.workflows.create(payload); setWorkflow(saved); setDirty(false); navigate(`/build/${saved.id}`, { replace: true }); return saved; }
    catch (error: any) { setMessage(error.message || 'Unable to save workflow.'); return null; }
    finally { setSaving(false); }
  };

  const openRun = async () => { const issue = validationError(nodes as WorkflowNode[], edges); if (issue) { setMessage(issue); return; } const current = workflow || await save(); if (current) setRunOpen(true); };
  const run = async (input: Record<string, unknown>) => { const current = workflow || await save(); if (!current) return; const result = await api.runs.start(current.id, input); navigate(`/run/${current.id}/${result.id}`); };

  const publish = async () => { const current = workflow || await save(); if (!current) return; setPublishing(true); try { const version = await api.workflows.publish(current.id); setDirty(false); setMessage(`Published version ${version.version}. New runs use this immutable snapshot.`); } catch (error: any) { setMessage(error.message || 'Unable to publish workflow.'); } finally { setPublishing(false); } };

  return <ReactFlowProvider><div className="flex-1 flex flex-col h-full overflow-hidden"><header className="h-14 border-b-[3px] border-foreground flex items-center justify-between px-4 shrink-0 bg-card"><div className="flex items-center gap-4 font-black text-lg"><Link to="/" className="text-muted-foreground hover:text-foreground"><ArrowLeft className="w-5 h-5" /></Link><input value={name} onChange={event => { setName(event.target.value); setDirty(true); }} className="text-foreground bg-transparent border-b-[3px] border-foreground" aria-label="Workflow name" />{dirty && <span className="text-xs font-normal text-primary">Unsaved changes</span>}</div><div className="flex items-center gap-2"><button onClick={save} disabled={saving || publishing} className="brutal-btn-sm flex items-center gap-2 bg-secondary text-secondary-foreground px-3 py-1.5 text-sm font-medium"><Save className="w-4 h-4" />Save draft</button><button onClick={publish} disabled={saving || publishing} className="brutal-btn-sm px-3 py-1.5 text-sm font-medium bg-card">{publishing ? 'Publishing…' : 'Publish'}</button><button onClick={openRun} disabled={saving || publishing} className="brutal-btn flex items-center gap-2 bg-primary text-primary-foreground px-3 py-1.5 text-sm font-medium"><Play className="w-4 h-4" />Run published</button></div></header>{message && <div className="border-b-[2px] border-destructive bg-destructive/10 px-4 py-2 text-sm text-destructive" role="alert">{message}</div>}<main className="flex-1 flex overflow-hidden"><div className="flex-1 h-full p-4 relative"><DagCanvas /></div><NodeConfigPanel /></main></div><RunDialog open={runOpen} workflowName={name} running={saving} onClose={() => setRunOpen(false)} onRun={run} /></ReactFlowProvider>;
}
