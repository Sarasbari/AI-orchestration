import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode; }
interface State { error: Error | null; }

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render failed', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <main className="flex flex-1 items-center justify-center p-8"><section className="max-w-lg rounded-lg border bg-card p-6 shadow-sm"><h1 className="text-xl font-semibold">This page could not be displayed</h1><p className="mt-2 text-sm text-muted-foreground">{this.state.error.message || 'An unexpected rendering error occurred.'}</p><div className="mt-5 flex gap-3"><a href="/" className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">Return to workflows</a><button onClick={() => this.setState({ error: null })} className="rounded-md border px-3 py-2 text-sm">Try again</button></div></section></main>;
  }
}
