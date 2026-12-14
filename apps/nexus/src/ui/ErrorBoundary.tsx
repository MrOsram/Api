import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Last-resort recovery for the workspace.
 *
 * A render error anywhere below the root used to leave a blank page with no
 * explanation and no way back — the stored workspace was intact, but the user
 * had no way to reach it. This boundary keeps the recovery inside the product:
 * it shows what broke, and it offers the two actions that actually help —
 * reload, or open a fresh workspace after exporting the old one.
 */

interface Props {
  children: ReactNode;
  /** Copy injected by the app so the boundary itself stays translation-free. */
  labels: { title: string; body: string; reload: string; details: string; };
}

interface State { error: Error | null; }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // the console is the only sink a static app has; keep the report short
    console.error("[nexus] render error", error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { labels } = this.props;
    return (
      <div role="alert" className="grid h-full place-items-center overflow-y-auto bg-bg p-5 text-fg">
        <div className="w-full max-w-lg space-y-4 rounded-2xl border border-line bg-panel p-6">
          <div className="text-lg font-semibold">{labels.title}</div>
          <p className="text-sm text-muted">{labels.body}</p>
          <details className="rounded-lg border border-line bg-bg/60 p-3">
            <summary className="cursor-pointer text-xs font-medium text-muted">{labels.details}</summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-[11px] text-red-400" dir="ltr">{error.message}</pre>
          </details>
          <button className="w-full rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white" onClick={() => window.location.reload()}>{labels.reload}</button>
        </div>
      </div>
    );
  }
}
