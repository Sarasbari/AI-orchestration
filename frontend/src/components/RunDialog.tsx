import { useState } from 'react';

interface RunDialogProps {
  open: boolean;
  workflowName: string;
  running?: boolean;
  onClose: () => void;
  onRun: (input: Record<string, unknown>) => Promise<void>;
}

export function RunDialog({ open, workflowName, running = false, onClose, onRun }: RunDialogProps) {
  const [text, setText] = useState('');
  const [extra, setExtra] = useState('{}');
  const [error, setError] = useState('');

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    let additional: Record<string, unknown>;
    try {
      const parsed = JSON.parse(extra || '{}');
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('Additional input must be a JSON object.');
      additional = parsed;
    } catch (err: any) {
      setError(err.message === 'Additional input must be a JSON object.' ? err.message : 'Additional input must be valid JSON.');
      return;
    }
    setError('');
    try {
      await onRun({ ...additional, text });
    } catch (err: any) {
      setError(err.message || 'Unable to start workflow.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Run workflow">
      <form onSubmit={submit} className="w-full max-w-xl rounded-lg border bg-card p-6 shadow-xl space-y-4">
        <div><h2 className="text-lg font-semibold">Run {workflowName}</h2><p className="text-sm text-muted-foreground">Values are available to prompts as <code>{'{{input.text}}'}</code> and <code>{'{{input.field}}'}</code>.</p></div>
        <label className="block text-sm font-medium">Input text<textarea required value={text} onChange={event => setText(event.target.value)} className="mt-1 min-h-28 w-full rounded-md border bg-background px-3 py-2" placeholder="Paste the text or request this workflow should process." /></label>
        <label className="block text-sm font-medium">Additional input (optional JSON)<textarea value={extra} onChange={event => setExtra(event.target.value)} className="mt-1 min-h-24 w-full rounded-md border bg-background px-3 py-2 font-mono text-xs" aria-describedby="extra-input-help" /><span id="extra-input-help" className="text-xs text-muted-foreground">Example: {'{"audience":"customer","tone":"friendly"}'}</span></label>
        {error && <p className="rounded bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} disabled={running} className="rounded-md border px-3 py-2 text-sm">Cancel</button><button type="submit" disabled={running} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{running ? 'Starting…' : 'Start run'}</button></div>
      </form>
    </div>
  );
}
