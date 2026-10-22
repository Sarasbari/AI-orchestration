import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ReactFlowProvider, useOnSelectionChange } from '@xyflow/react';
import { ArrowLeft, Activity, CheckCircle, XCircle, Ban } from 'lucide-react';
import { DagCanvas } from '../components/DagCanvas';
import { useSocket } from '../hooks/useSocket';
import { useWorkflowStore } from '../store/workflowStore';
import { RunDetailResponse, RunStatus } from '@ai-orchestration/shared';
import { api } from '../lib/api';

export function RunViewer() {
  return <ReactFlowProvider><RunViewerContent /></ReactFlowProvider>;
}

function RunViewerContent() {
  const { workflowId, runId } = useParams<{ workflowId: string; runId: string }>();
  const [runData, setRunData] = useState<RunDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [actionError, setActionError] = useState('');
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const { isConnected, events } = useSocket(runId || '');
  const { nodes, setNodes, setEdges, updateNodeStatus, updateNodeOutput } = useWorkflowStore();

  useEffect(() => {
    if (!workflowId || !runId) { setLoadError('This run link is incomplete.'); setLoading(false); return; }
    let active = true;
    setLoading(true); setLoadError('');
    api.runs.get(workflowId, runId).then((data: RunDetailResponse) => {
      if (!active) return;
      setRunData(data);
      const runNodes = new Map(data.nodes.map(node => [node.node_id, node]));
      setNodes(data.workflow.definition.nodes.map(node => {
        const state = runNodes.get(node.id);
        return { id: node.id, type: 'customNode', position: node.position, data: { label: node.label, type: node.type, config: node.config, status: state?.status || 'pending', output: state?.output, error: state?.error } };
      }) as any);
      setEdges(data.workflow.definition.edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target, animated: true })));
    }).catch((error: any) => { if (active) setLoadError(error.message || 'Unable to load this run.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workflowId, runId, retryKey, setNodes, setEdges]);

  useEffect(() => {
    const event = events.at(-1);
    if (!event) return;
    if (event.type === 'node_status') updateNodeStatus(event.data.nodeId, event.data.status, event.data.error);
    if (event.type === 'node_output') updateNodeOutput(event.data.nodeId, event.data.output);
    if (event.type === 'run_status') setRunData(current => current ? { ...current, run: { ...current.run, status: event.data.status } } : current);
  }, [events, updateNodeOutput, updateNodeStatus]);

  useOnSelectionChange({ onChange: ({ nodes: selected }) => setSelectedNode(selected.length === 1 ? nodes.find(node => node.id === selected[0].id) || null : null) });

  const decideApproval = useCallback(async (approved: boolean) => {
    if (!runId || !selectedNode) return;
    setActionError('');
    try { if (approved) await api.runs.approve(runId, selectedNode.id); else await api.runs.reject(runId, selectedNode.id); setRetryKey(key => key + 1); }
    catch (error: any) { setActionError(error.message || 'Unable to record this approval decision.'); }
  }, [runId, selectedNode]);
  const cancel = useCallback(async () => {
    if (!runId || !window.confirm('Cancel this run? Active nodes will stop accepting completion callbacks.')) return;
    setActionError('');
    try { await api.runs.cancel(runId); setRetryKey(key => key + 1); }
    catch (error: any) { setActionError(error.message || 'Unable to cancel this run.'); }
  }, [runId]);

  if (loading) return <div className="p-8">Loading run data...</div>;
  if (loadError || !runData) return <main className="flex flex-1 items-center justify-center p-8"><section className="max-w-lg brutal-modal bg-card p-6"><h1 className="text-xl">Unable to display this run</h1><p className="mt-2 text-sm text-muted-foreground">{loadError || 'This run is unavailable.'}</p><div className="mt-5 flex gap-3"><button onClick={() => setRetryKey(key => key + 1)} className="brutal-btn bg-primary px-3 py-2 text-sm text-primary-foreground">Retry</button><Link to="/" className="brutal-btn-sm px-3 py-2 text-sm bg-card">Return to workflows</Link></div></section></main>;

  const status = runData.run.status;
  return <div className="flex-1 flex flex-col h-full overflow-hidden"><header className="h-14 border-b-[3px] border-foreground flex items-center justify-between px-4 shrink-0 bg-card"><div className="flex items-center gap-4 font-black text-lg"><Link to="/" className="text-muted-foreground hover:text-foreground"><ArrowLeft className="w-5 h-5" /></Link><span>Run Viewer: <span className="font-normal text-muted-foreground">{runId}</span></span></div><div className="flex items-center gap-3 text-sm"><span>Socket: {isConnected ? <span className="font-medium text-primary">Connected</span> : <span className="text-muted-foreground">Disconnected</span>}</span>{status === RunStatus.RUNNING && <button onClick={cancel} className="brutal-btn-destructive flex items-center gap-1 px-2 py-1 text-destructive text-xs"><Ban className="h-3 w-3" />Cancel</button>}<span className="flex items-center gap-2 rounded-[4px] border-[2px] border-foreground bg-muted px-3 py-1 shadow-[2px_2px_0_#1d1d1f]">Status: {status === RunStatus.SUCCESS && <CheckCircle className="h-4 w-4 text-primary" />}{status === RunStatus.FAILED && <XCircle className="h-4 w-4 text-destructive" />}{status === RunStatus.RUNNING && <Activity className="h-4 w-4 animate-pulse text-primary" />}<span className="capitalize font-medium">{status}</span></span></div></header><main className="flex flex-1 overflow-hidden"><div className="relative h-full flex-1 p-4"><DagCanvas readOnly /></div><aside className="flex w-96 flex-col border-l-[3px] border-foreground bg-card"><div className="h-14 border-b-[2px] border-foreground px-4 flex items-center font-black">Node Inspector</div><div className="flex-1 overflow-y-auto p-4">{!selectedNode ? <div className="space-y-4"><p className="mt-6 text-center text-sm text-muted-foreground">Select a node to view execution details and output.</p><section><h3 className="mb-2 text-sm font-black">Execution timeline</h3><ol className="space-y-2 border-l-[2px] border-foreground pl-3 text-xs">{(runData.events || []).map(event => <li key={event.id}><span className="font-medium">{event.event_type}</span><span className="ml-2 text-muted-foreground">{new Date(event.created_at).toLocaleTimeString()}</span></li>)}{!(runData.events || []).length && <li className="text-muted-foreground">Waiting for events…</li>}</ol></section>{actionError && <p className="text-sm text-destructive">{actionError}</p>}</div> : <div className="space-y-5"><div><h3 className="text-lg font-black">{selectedNode.data?.label}</h3><p className="mt-1 text-sm capitalize text-muted-foreground">{selectedNode.data?.type} · {selectedNode.data?.status || 'pending'}</p></div><section><h4 className="mb-2 text-sm font-black">Configuration</h4><pre className="overflow-x-auto rounded-[4px] border-[2px] border-foreground bg-muted p-3 text-xs">{JSON.stringify(selectedNode.data?.config, null, 2)}</pre></section>{selectedNode.data?.output && <section><h4 className="mb-2 text-sm font-black">Execution output</h4><pre className="overflow-x-auto rounded-[4px] border-[2px] border-foreground bg-foreground p-3 text-xs text-primary-foreground">{JSON.stringify(selectedNode.data.output, null, 2)}</pre></section>}{selectedNode.data?.error && <section><h4 className="mb-2 text-sm font-black text-destructive">Execution error</h4><pre className="whitespace-pre-wrap rounded-[4px] border-[2px] border-destructive bg-destructive/10 p-3 text-xs text-destructive">{selectedNode.data.error}</pre></section>}{selectedNode.data?.status === 'awaiting_approval' && <div className="space-y-2"><div className="flex gap-2"><button onClick={() => decideApproval(true)} className="brutal-btn bg-primary px-3 py-2 text-sm text-primary-foreground">Approve</button><button onClick={() => decideApproval(false)} className="brutal-btn-destructive bg-destructive px-3 py-2 text-sm text-primary-foreground">Reject</button></div>{actionError && <p className="text-sm text-destructive">{actionError}</p>}</div>}</div>}</div></aside></main></div>;
}
