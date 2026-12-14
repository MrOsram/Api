import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Keeps a render error inside the console instead of blanking the whole page.
 * The workspace itself is persisted, so reloading loses nothing; the boundary
 * only has to say that, and offer the reload.
 */
interface Props {
  children: ReactNode;
  labels: { title: string; body: string; reload: string; details: string };
}
interface State { error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[astra] render error', error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { labels } = this.props;
    return (
      <div role="alert" className="grid h-full place-items-center overflow-y-auto bg-paper p-6 text-ink">
        <div className="w-full max-w-lg space-y-4 border border-rule bg-panel p-6">
          <div className="mono text-[0.72rem] tracking-[0.18em] uppercase text-inks">{labels.title}</div>
          <p className="text-sm leading-relaxed text-ink/80">{labels.body}</p>
          <details className="border border-rule bg-paper/60 p-3">
            <summary className="cursor-pointer text-xs text-inks">{labels.details}</summary>
            <pre dir="ltr" className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-[11px] text-red-500">{error.message}</pre>
          </details>
          <button
            onClick={() => window.location.reload()}
            className="w-full border border-ink bg-ink px-4 py-2 text-sm text-paper transition hover:opacity-90"
          >{labels.reload}</button>
        </div>
      </div>
    );
  }
}
