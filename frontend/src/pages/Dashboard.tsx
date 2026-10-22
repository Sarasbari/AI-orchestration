import { Link, useNavigate } from 'react-router-dom';
import { PlusCircle, Play, Settings, Sparkles } from 'lucide-react';
import { useState, useEffect } from 'react';
import { LLMProvider, Workflow, RunSummary } from '@ai-orchestration/shared';
import { api } from '../lib/api';
import { RunDialog } from '../components/RunDialog';
import { TemplateId, workflowTemplates, createTemplate } from '../lib/templates';
import { modelListId, groqModels } from '../lib/providerModels';
import { useGeminiModels } from '../hooks/useGeminiModels';

export function Dashboard() {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [runTarget, setRunTarget] = useState<Workflow | null>(null);
  const [running, setRunning] = useState(false);
  const [templateId, setTemplateId] = useState<TemplateId | null>(null);
  const [provider, setProvider] = useState<LLMProvider>(LLMProvider.GROQ);
  const [model, setModel] = useState('');
  const [templateError, setTemplateError] = useState('');
  const gemini = useGeminiModels(!!templateId && provider === LLMProvider.GEMINI);
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([api.workflows.list(), api.runs.list()]).then(([nextWorkflows, nextRuns]) => { setWorkflows(nextWorkflows); setRuns(nextRuns); }).catch((err) => {
      if (err.message.includes('Unauthorized') || err.message.includes('Failed to fetch')) navigate('/auth');
    }).finally(() => setLoading(false));
  }, [navigate]);

  const startRun = async (input: Record<string, unknown>) => {
    if (!runTarget) return;
    setRunning(true);
    try { const res = await api.runs.start(runTarget.id, input); navigate(`/run/${runTarget.id}/${res.id}`); }
    finally { setRunning(false); }
  };

  const importTemplate = () => {
    if (!templateId || !model.trim()) { setTemplateError('Choose a provider and select a model before importing this template.'); return; }
    if (provider === LLMProvider.GEMINI && !gemini.models.includes(model)) { setTemplateError('Choose one of the available Gemini models before importing this template.'); return; }
    navigate('/build', { state: { template: createTemplate(templateId, provider, model.trim()) } });
  };

  return <div className="p-8 max-w-6xl mx-auto w-full">
    <div className="flex justify-between items-center mb-8"><div><h1 className="text-3xl text-foreground">Workflows</h1><p className="text-muted-foreground mt-1">Manage and monitor your agent workflows</p></div><Link to="/build" className="brutal-btn flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2"><PlusCircle className="w-5 h-5" />Create Workflow</Link></div>
    <section className="mb-10"><div className="mb-3 flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary" /><h2 className="text-lg">Quick start templates</h2></div><div className="grid gap-4 md:grid-cols-3">{workflowTemplates.map(template => <article key={template.id} className="brutal-card bg-card p-4"><h3 className="font-semibold">{template.name}</h3><p className="mt-1 min-h-10 text-sm text-muted-foreground">{template.description}</p><button onClick={() => { setTemplateId(template.id); setTemplateError(''); }} className="mt-4 text-sm font-medium text-primary hover:underline">Use template</button></article>)}</div><p className="mt-2 text-xs text-muted-foreground">Groq models remain editable; Gemini choices are verified for the configured account.</p></section>
    <section><h2 className="mb-4 text-lg">Your workflows</h2><div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">{loading ? <div className="text-muted-foreground">Loading workflows...</div> : workflows.map(wf => <div key={wf.id} className="brutal-card bg-card p-5"><h3 className="font-semibold text-lg">{wf.name}</h3><p className="text-sm text-muted-foreground mt-1 line-clamp-2">{wf.description || 'No description provided.'}</p><div className="mt-6 flex items-center justify-between"><span className="text-xs text-muted-foreground">Updated {new Date(wf.updated_at).toLocaleDateString()}</span><div className="flex gap-2"><button onClick={() => setRunTarget(wf)} className="brutal-btn-sm p-2 text-muted-foreground hover:text-primary bg-card" title="Run Workflow"><Play className="w-4 h-4" /></button><Link to={`/build/${wf.id}`} className="brutal-btn-sm p-2 text-muted-foreground hover:text-primary bg-card" title="Edit Workflow"><Settings className="w-4 h-4" /></Link></div></div></div>)}{!loading && workflows.length === 0 && <div className="col-span-full py-12 text-center text-muted-foreground border-[3px] border-dashed border-foreground rounded-[4px]">No workflows found. Choose a quick-start template or create one from scratch.</div>}</div></section>
    <section className="mt-10"><h2 className="mb-4 text-lg">Recent runs</h2><div className="overflow-x-auto brutal-card bg-card"><table className="w-full text-left text-sm"><thead className="border-b-[2px] border-foreground bg-muted text-muted-foreground"><tr><th className="p-3 font-medium">Workflow</th><th className="p-3 font-medium">Trigger</th><th className="p-3 font-medium">Status</th><th className="p-3 font-medium">Started</th></tr></thead><tbody>{runs.map(run => <tr key={run.id} className="border-b border-foreground/20 last:border-0 hover:bg-muted/30"><td className="p-3"><Link className="font-medium hover:underline" to={`/run/${run.workflow_id}/${run.id}`}>{run.workflow_name}</Link></td><td className="p-3 capitalize">{run.trigger_type || 'manual'}</td><td className="p-3 capitalize">{run.status}</td><td className="p-3 text-muted-foreground">{new Date(run.created_at).toLocaleString()}</td></tr>)}{!runs.length && <tr><td colSpan={4} className="p-6 text-center text-muted-foreground">No runs yet. Start a workflow to see its execution history.</td></tr>}</tbody></table></div></section>
    <RunDialog open={!!runTarget} workflowName={runTarget?.name || 'workflow'} running={running} onClose={() => setRunTarget(null)} onRun={startRun} />
    {templateId && <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"><div className="w-full max-w-md space-y-4 brutal-modal bg-card p-6"><div><h2 className="text-lg">Configure template</h2><p className="text-sm text-muted-foreground">Select the real provider and model this template will call.</p></div><label className="block text-sm font-medium">Provider<select value={provider} onChange={event => { setProvider(event.target.value as LLMProvider); setModel(''); }} className="mt-1 h-10 w-full bg-background px-3 brutal-input"><option value={LLMProvider.GROQ}>Groq</option><option value={LLMProvider.GEMINI}>Gemini</option></select></label><label className="block text-sm font-medium">Model{provider === LLMProvider.GEMINI ? <><select required value={model} onChange={event => setModel(event.target.value)} disabled={gemini.loading || !!gemini.error} className="mt-1 h-10 w-full bg-background px-3 brutal-input"><option value="">{gemini.loading ? 'Loading available Gemini models…' : 'Select a Gemini model'}</option>{gemini.models.map(option => <option key={option} value={option}>{option}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">Only models available to this Gemini account are shown.</span></> : <><input required list={modelListId(provider)} value={model} onChange={event => setModel(event.target.value)} placeholder="Choose a suggestion or enter your own" className="mt-1 h-10 w-full bg-background px-3 brutal-input" /><datalist id={modelListId(provider)}>{groqModels.map(option => <option key={option} value={option} />)}</datalist><span className="mt-1 block text-xs text-muted-foreground">Suggestions are shown when you click the field; you can enter another enabled Groq model.</span></>}</label>{gemini.error && <p className="text-sm text-destructive">{gemini.error}</p>}{templateError && <p className="text-sm text-destructive">{templateError}</p>}<div className="flex justify-end gap-2"><button onClick={() => setTemplateId(null)} className="brutal-btn-sm px-3 py-2 text-sm bg-card">Cancel</button><button onClick={importTemplate} disabled={provider === LLMProvider.GEMINI && (gemini.loading || !!gemini.error)} className="brutal-btn bg-primary px-3 py-2 text-sm text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60">Open in builder</button></div></div></div>}
  </div>;
}
