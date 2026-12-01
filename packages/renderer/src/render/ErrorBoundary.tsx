// ============================================================================
//  @fuaran-ui/renderer/render/ErrorBoundary — NodeKind.ErrorBoundary (Phase 60).
//  React still has no hook equivalent, so this uses the class-component
//  getDerivedStateFromError pattern. The child renders with `inErrorBoundary =
//  true` (so the per-node guard suspends and throws propagate to the boundary);
//  the fallback renders with `inErrorBoundary = false` (so its own subtree
//  re-enables the per-node guard). Mirrors the F# boundary's try/catch shape.
//
//  `GenericErrorBoundary` is the reusable primitive the NodeKind.Custom
//  dispatch wraps a registered component in outside any ErrorBoundary, so a
//  throw shows the per-node guard's failure element (Phases 2041, 2916).
//
//  Each records the failure it shows through the host's telemetry sink (Phase
//  2920): the boundary as an `error-boundary` failure of its own node, the
//  generic primitive through the guard's element, as a `per-node-guard` one.
// ============================================================================

import { Component, type ReactNode } from 'react';

import type { ErrorBoundarySpec, Node } from '@fuaran-ui/schema';

import type { RenderContext } from '../context.js';
import { nodeKindName, recordRenderFailure, renderFailureReportOf, renderNode } from './core.js';

interface BoundaryState {
  readonly hasError: boolean;
  /** The caught error, for the failure record (Phase 2920). */
  readonly error?: unknown;
}

/** Generic catch-and-render-fallback boundary (the reusable primitive). */
export class GenericErrorBoundary extends Component<
  { readonly children: ReactNode; readonly fallback: (error: Error) => ReactNode },
  { error: Error | undefined }
> {
  override state: { error: Error | undefined } = { error: undefined };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override render(): ReactNode {
    if (this.state.error !== undefined) return this.props.fallback(this.state.error);
    return this.props.children;
  }
}

interface NodeBoundaryProps<TMsg> {
  readonly ctx: RenderContext<TMsg>;
  readonly parentNodeId: string;
  readonly spec: ErrorBoundarySpec<TMsg>;
}

/** NodeKind.ErrorBoundary renderer — renders child, falls back to fallback subtree. */
export class ErrorBoundaryRenderer<TMsg> extends Component<NodeBoundaryProps<TMsg>, BoundaryState> {
  override state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { hasError: true, error };
  }

  override render(): ReactNode {
    const { ctx, parentNodeId, spec } = this.props;
    if (this.state.hasError) {
      const fallback: Node<TMsg> = spec.fallback;
      const fallbackCtx: RenderContext<TMsg> = { ...ctx, inErrorBoundary: false };
      // Phase 2920 — the failure is recorded against the boundary, its id and
      // its kind, as the reference host records it, once per failure shown.
      return (
        <>
          {renderNode(fallbackCtx, fallback)}
          {recordRenderFailure(
            renderFailureReportOf(ctx),
            parentNodeId,
            nodeKindName({ kind: 'ErrorBoundary', spec }),
            this.state.error,
            'error-boundary',
          )}
        </>
      );
    }
    const childCtx: RenderContext<TMsg> = { ...ctx, inErrorBoundary: true };
    return renderNode(childCtx, spec.child);
  }
}
