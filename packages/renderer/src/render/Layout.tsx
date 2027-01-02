// ============================================================================
//  @fuaran-ui/renderer/render/Layout — every LayoutKind variant.
//  Mirrors the F# renderer's renderLayout: Dashboard / Stack / Card / Grid /
//  SplitPanel / Tabs / StatList / Disclosure / Stepper. DOM structure + class
//  names + ARIA are byte-for-byte parity with the F# renderer (the packaged
//  reference CSS keys off them).
// ============================================================================

import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement, ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import type { LayoutKind, Node, SplitPanelSpec, TabHeader } from '@fuaran-ui/schema';

import { readState, renderText, tryResolve, tryResolveFieldValue } from '../bindings.js';
import { boxRoleTagAndClass, gridFact, masonryFact, printBreakClasses } from '../classNames.js';
import type { RenderContext } from '../context.js';
import { runAction, writeBackTo } from '../context.js';
import { renderChildren, renderNode } from './core.js';
import { sanitizeCssValueForSlot, sanitizeThemeScope } from '../sanitize.js';
import { mergeThemeScope, themeScopeDeclarations, themeToStyle } from '../theme.js';
import { iconHook } from './iconHook.js';

// ─── Popover (Phase 1119) ────────────────────────────────────────────────────
//
// `ModalSpec.modality = 'Popover'` selects the NON-BLOCKING overlay. Everything
// in this component is renderer-owned: where the surface is placed, which way it
// flips at a viewport edge, how far off its anchor it sits, and which gestures
// close it. Nothing on the wire names a pixel or an event — WIRE_FORMAT.md
// §3.6.11 — which is why this lives here rather than in four more wire members.
//
// The RENDERED markup is byte-identical to the SSR floor: same wrapper, same
// classes, same `role`, same `[hidden]`. Placement is applied IMPERATIVELY to
// the element after mount, never as a `style` prop, so hydration finds the DOM
// the server emitted — the same posture the modal's focus management takes.
//
// When no anchor resolves, this positions NOTHING and the surface stays in the
// document flow where the node sits. It does not guess and it does not centre
// itself: a surface floating mid-screen with no scrim is the one outcome a
// reader cannot interpret, and the validator reports both unanchored shapes
// (FUARAN122) so the fallback is described rather than silent.

const POPOVER_GAP = 8;

const findAnchor = (anchorId: string | undefined): Element | null => {
  if (anchorId === undefined || anchorId === '' || typeof document === 'undefined') return null;
  return document.querySelector(`[data-fuaran-node-id="${anchorId.replace(/"/g, '\\"')}"]`);
};

const PopoverSurface = ({
  hidden,
  anchor,
  dismissable,
  onDismiss,
  style,
  children,
}: {
  readonly hidden: boolean;
  readonly anchor?: string;
  readonly dismissable: boolean;
  readonly onDismiss: () => void;
  readonly style?: CSSProperties;
  readonly children: ReactNode;
}): ReactElement => {
  const ref = useRef<HTMLDivElement | null>(null);
  const isOpen = !hidden;

  // Placement, and the re-placement on scroll / resize while open. `scroll` is
  // captured because a scroll event does not bubble, so the capture phase is the
  // only way to see one from a nested scroller and move with the anchor.
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const place = (): void => {
      const anchorEl = isOpen ? findAnchor(anchor) : null;
      if (anchorEl === null) {
        el.style.position = '';
        el.style.top = '';
        el.style.left = '';
        el.removeAttribute('data-fuaran-popover-placement');
        return;
      }
      // Coordinates are viewport-relative from getBoundingClientRect, so fixed
      // positioning needs no scroll arithmetic and no offset-parent archaeology
      // — the two things that make hand-rolled anchoring wrong under any
      // transformed ancestor.
      const a = anchorEl.getBoundingClientRect();
      el.style.position = 'fixed';
      el.style.top = '0px';
      el.style.left = '0px';
      const s = el.getBoundingClientRect();
      const roomBelow = window.innerHeight - a.bottom - POPOVER_GAP;
      const roomAbove = a.top - POPOVER_GAP;
      // A single either/or, preferring below on a tie. There is no left/right
      // axis and no "auto" strategy: a second axis needs a preference to choose
      // between them, and a preference is a wire member the charter declines.
      const above = s.height > roomBelow && roomAbove > roomBelow;
      const top = above ? a.top - POPOVER_GAP - s.height : a.bottom + POPOVER_GAP;
      const maxLeft = window.innerWidth - s.width - POPOVER_GAP;
      const left = Math.max(POPOVER_GAP, Math.min(a.left, maxLeft));
      el.style.top = `${String(Math.round(top))}px`;
      el.style.left = `${String(Math.round(left))}px`;
      el.setAttribute('data-fuaran-popover-placement', above ? 'above' : 'below');
    };
    place();
    if (!isOpen || anchor === undefined) return;
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [isOpen, anchor]);

  // Light dismiss. The ANCHOR is excluded from the outside test deliberately: it
  // is normally the control that opened the surface, so a dismiss on its own
  // pointerdown would race the open it is about to perform. `pointerdown` rather
  // than `click`, and `Escape` on the document rather than on the surface —
  // nothing here holds focus, so a keydown on the surface would mostly not fire.
  useEffect(() => {
    if (!isOpen || !dismissable || typeof document === 'undefined') return;
    const el = ref.current;
    const anchorEl = findAnchor(anchor);
    const onPointerDown = (e: Event): void => {
      const target = e.target as globalThis.Node | null;
      if (el !== null && target !== null && el.contains(target)) return;
      if (anchorEl !== null && target !== null && anchorEl.contains(target)) return;
      onDismiss();
    };
    const onKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape' || e.key === 'Esc') onDismiss();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, anchor, dismissable, onDismiss]);

  return (
    <div
      className="fuaran-popover"
      ref={ref}
      {...(hidden ? { hidden: true } : {})}
      {...(anchor !== undefined ? { 'data-fuaran-popover-anchor': anchor } : {})}
      {...(style !== undefined ? { style } : {})}
    >
      {children}
    </div>
  );
};

const FOLLOW_END_THRESHOLD_PX = 24;

const ScrollAreaContainer = ({
  axisClass,
  followEnd,
  style,
  children,
}: {
  readonly axisClass: string;
  readonly followEnd: boolean;
  readonly style?: CSSProperties | undefined;
  readonly children: ReactNode;
}): ReactElement => {
  const ref = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef<boolean>(true);

  useEffect(() => {
    const el = ref.current;
    if (!followEnd || el === null) return;
    if (pinnedRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  });

  return (
    <div
      ref={ref}
      className={axisClass}
      tabIndex={0}
      {...(followEnd
        ? {
            'data-fuaran-follow-end': 'true',
            onScroll: () => {
              const el = ref.current;
              if (el !== null) {
                pinnedRef.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_END_THRESHOLD_PX;
              }
            },
          }
        : {})}
      {...(style !== undefined ? { style } : {})}
    >
      {children}
    </div>
  );
};

const isEditableEventTarget = (target: EventTarget | null): boolean => {
  const el = target as { readonly tagName?: string; readonly isContentEditable?: boolean } | null;
  if (el === null) return false;
  if (el.isContentEditable === true) return true;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
};

const splitPct = (w: number): number => Math.floor(w * 100 + 0.5);

const clampSplitWeight = (minW: number, maxW: number, value: number): number =>
  Number.isFinite(value) ? Math.max(minW, Math.min(maxW, value)) : minW;

const InteractiveSplitPanel = <TMsg,>({
  ctx,
  spec,
  left,
  right,
}: {
  readonly ctx: RenderContext<TMsg>;
  readonly spec: SplitPanelSpec<TMsg>;
  readonly left: readonly ReactElement[];
  readonly right: readonly ReactElement[];
}): ReactElement => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<boolean>(false);

  const rawMin =
    spec.minWeight !== undefined &&
    Number.isFinite(spec.minWeight) &&
    spec.minWeight >= 0.05 &&
    spec.minWeight <= 0.95
      ? spec.minWeight
      : 0.05;
  const rawMax =
    spec.maxWeight !== undefined &&
    Number.isFinite(spec.maxWeight) &&
    spec.maxWeight >= 0.05 &&
    spec.maxWeight <= 0.95
      ? spec.maxWeight
      : 0.95;
  const minW = rawMin <= rawMax ? rawMin : 0.05;
  const maxW = rawMin <= rawMax ? rawMax : 0.95;

  const stateWeightRaw =
    spec.weightStateKey !== undefined ? readState(ctx.sources, spec.weightStateKey) : undefined;
  const fallbackWeight = Number.isFinite(spec.weight) ? spec.weight : 0.5;
  const rawWeight =
    typeof stateWeightRaw === 'number' && Number.isFinite(stateWeightRaw)
      ? stateWeightRaw
      : fallbackWeight;
  const effWeight = clampSplitWeight(minW, maxW, rawWeight);

  const stateCollapsedRaw =
    spec.collapsedStateKey !== undefined
      ? readState(ctx.sources, spec.collapsedStateKey)
      : undefined;
  const collapsed = typeof stateCollapsedRaw === 'boolean' ? stateCollapsedRaw : false;

  const leftWeight = collapsed ? 0 : effWeight;
  const rightWeight = collapsed ? 1 : 1 - effWeight;
  const pctMin = splitPct(minW);
  const pctMax = splitPct(maxW);
  const pctNow = collapsed ? 0 : splitPct(effWeight);

  const dispatchWeight = (nextW: number): void => {
    const key = spec.weightStateKey;
    if (key === undefined || key.startsWith('host.')) return;
    runAction(ctx, { kind: 'SetState', key, value: clampSplitWeight(minW, maxW, nextW) });
  };

  const dispatchToggleCollapse = (): void => {
    const key = spec.collapsedStateKey;
    if (key === undefined || key.startsWith('host.')) return;
    runAction(ctx, { kind: 'SetState', key, value: !collapsed });
  };

  const applyPointer = (clientX: number): void => {
    if (spec.weightStateKey === undefined) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!Number.isFinite(rect.width) || rect.width <= 0) return;
    const raw = (clientX - rect.left) / rect.width;
    const rounded = Math.round(clampSplitWeight(minW, maxW, raw) * 10000) / 10000;
    dispatchWeight(rounded);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (spec.weightStateKey === undefined) return;
    e.preventDefault();
    draggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // jsdom or synthetic pointer events may not implement capture
    }
    applyPointer(e.clientX);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current || spec.weightStateKey === undefined) return;
    e.preventDefault();
    applyPointer(e.clientX);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
  };

  const onSeparatorKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (spec.weightStateKey !== undefined) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        dispatchWeight(Math.round((effWeight - 0.05) * 10000) / 10000);
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        dispatchWeight(Math.round((effWeight + 0.05) * 10000) / 10000);
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        dispatchWeight(minW);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        dispatchWeight(maxW);
        return;
      }
    }
    if (spec.collapsedStateKey !== undefined && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      dispatchToggleCollapse();
    }
  };

  return (
    <div
      ref={containerRef}
      className={
        collapsed
          ? 'fuaran-layout-split-panel fuaran-split-interactive fuaran-split-collapsed'
          : 'fuaran-layout-split-panel fuaran-split-interactive'
      }
      {...(collapsed ? { 'data-collapsed': 'true' } : {})}
    >
      <div
        className={
          collapsed
            ? 'fuaran-split-pane fuaran-split-pane-left fuaran-split-pane-collapsed'
            : 'fuaran-split-pane fuaran-split-pane-left'
        }
        style={{ flex: `${leftWeight.toFixed(6)} 1 0` }}
        {...(collapsed ? { 'aria-hidden': 'true' } : {})}
      >
        {left}
      </div>
      <div
        className="fuaran-split-divider"
        role="separator"
        aria-orientation="vertical"
        aria-valuemin={pctMin}
        aria-valuemax={pctMax}
        aria-valuenow={pctNow}
        aria-label="Resize panes"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onSeparatorKeyDown}
      />
      {spec.collapsedStateKey !== undefined && (
        <button
          className="fuaran-split-collapse-toggle"
          type="button"
          aria-expanded={collapsed ? 'false' : 'true'}
          aria-label={collapsed ? 'Expand pane' : 'Collapse pane'}
          onClick={() => dispatchToggleCollapse()}
        >
          {collapsed ? '\u25B8' : '\u25C2'}
        </button>
      )}
      <div
        className="fuaran-split-pane fuaran-split-pane-right"
        style={{ flex: `${rightWeight.toFixed(6)} 1 0` }}
      >
        {right}
      </div>
    </div>
  );
};

export const renderLayout = <TMsg,>(
  ctx: RenderContext<TMsg>,
  parentNodeId: string,
  layout: LayoutKind<TMsg>,
  semanticAttrs: Record<string, string> = {},
): ReactElement => {
  switch (layout.kind) {
    // Phase 390 + Phase 3159 (D78) — orthogonal landmark container. Every
    // `BoxRole` emits its semantic landmark element (`<div|section|main|nav|aside|header|footer>`)
    // and `.fuaran-box-{role}` class, and honours every `BoxLayout`
    // (`Auto | Flex | Grid | Masonry`). Headed boxes emit `<header class="fuaran-card-heading">`
    // + `<div class="fuaran-card-body ...">`.
    case 'Box': {
      const spec = layout.spec;
      const brk = printBreakClasses(spec.keepTogether, spec.breakBefore);
      const [roleTag, roleClass] = boxRoleTagAndClass(spec.role);
      const Tag = roleTag;
      const [themePairs, themeRefusalAttrs] = sanitizeThemeScope(spec.themeScope);
      const themeStyle: Record<string, string> | undefined =
        themePairs.length > 0 ? Object.fromEntries(themePairs) : undefined;

      let layoutClass: string;
      let layoutStyle: CSSProperties | undefined;
      let refusalAttrs: readonly (readonly [string, string])[] = [];

      if (spec.layout.kind === 'Auto') {
        layoutClass = 'fuaran-layout-dashboard';
      } else if (spec.layout.kind === 'Grid') {
        const g = spec.layout;
        const declaredTemplateColumns =
          g.templateColumns !== undefined ? g.templateColumns : `repeat(${g.cols}, 1fr)`;
        const [templateColumns, cssRefusalAttrs] = sanitizeCssValueForSlot(
          'grid-template-columns',
          declaredTemplateColumns,
        );
        const gridStyle: CSSProperties = { gridTemplateColumns: templateColumns };
        if (g.gap !== undefined) gridStyle.gap = `${g.gap}px`;
        // Phase 3206 — the narrow-screen rules cannot read the template, so the
        // grid states whether it was declared, or comes from a count of one.
        layoutClass = `fuaran-layout-grid${gridFact(g.templateColumns !== undefined, g.cols)}`;
        layoutStyle = gridStyle;
        refusalAttrs = cssRefusalAttrs;
      } else if (spec.layout.kind === 'Masonry') {
        const m = spec.layout;
        const masonryStyle: CSSProperties = { columnCount: m.cols };
        if (m.gap !== undefined) masonryStyle.gap = `${m.gap}px`;
        layoutClass = `fuaran-layout-masonry${masonryFact(m.cols)}`;
        layoutStyle = masonryStyle;
      } else {
        const f = spec.layout;
        const dir =
          f.direction === 'Horizontal' ? 'fuaran-stack-horizontal' : 'fuaran-stack-vertical';
        const wrap = f.wrap ? ' fuaran-stack-wrap' : '';
        layoutClass = `fuaran-layout-stack ${dir}${wrap}`;
        layoutStyle = f.gap !== undefined ? { gap: `${f.gap}px` } : undefined;
      }

      const keyBindings = spec.keyBindings ?? [];
      const keyBindingProps =
        keyBindings.length > 0
          ? {
              tabIndex: 0,
              'data-fuaran-key-bindings': keyBindings.map((kb) => kb.key).join(','),
              onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
                if (e.key !== 'Escape' && isEditableEventTarget(e.target)) return;
                const match = keyBindings.find((kb) => kb.key === e.key);
                if (match === undefined) return;
                e.preventDefault();
                e.stopPropagation();
                runAction(ctx, match.action);
              },
            }
          : {};

      const childThemeScope = mergeThemeScope(ctx.activeThemeScope, themePairs);
      const childCtx: RenderContext<TMsg> =
        childThemeScope !== undefined && childThemeScope !== ctx.activeThemeScope
          ? { ...ctx, activeThemeScope: childThemeScope }
          : ctx;

      if (spec.heading !== undefined) {
        return (
          <Tag
            className={`${roleClass}${brk}`}
            style={themeStyle as CSSProperties | undefined}
            {...keyBindingProps}
            {...Object.fromEntries(themeRefusalAttrs)}
          >
            <header className="fuaran-card-heading">{renderText(ctx.sources, spec.heading)}</header>
            <div
              className={`fuaran-card-body ${layoutClass}`}
              style={layoutStyle}
              {...Object.fromEntries(refusalAttrs)}
            >
              {renderChildren(childCtx, spec.children)}
            </div>
          </Tag>
        );
      }

      const combinedStyle: CSSProperties | undefined =
        themeStyle !== undefined && layoutStyle !== undefined
          ? ({ ...themeStyle, ...layoutStyle } as CSSProperties)
          : ((themeStyle as CSSProperties | undefined) ?? layoutStyle);

      return (
        <Tag
          className={`${roleClass} ${layoutClass}${brk}`}
          style={combinedStyle}
          {...keyBindingProps}
          {...Object.fromEntries([...refusalAttrs, ...themeRefusalAttrs])}
        >
          {renderChildren(childCtx, spec.children)}
        </Tag>
      );
    }

    case 'SplitPanel': {
      const rendered = renderChildren(ctx, layout.spec.children);
      const left = rendered.length > 0 ? rendered.slice(0, 1) : [];
      const right = rendered.length > 1 ? rendered.slice(1) : [];
      if (layout.spec.weightStateKey !== undefined || layout.spec.collapsedStateKey !== undefined) {
        return <InteractiveSplitPanel ctx={ctx} spec={layout.spec} left={left} right={right} />;
      }
      const weightLeft = Math.max(0, Math.min(1, layout.spec.weight));
      const weightRight = 1 - weightLeft;
      return (
        <div className="fuaran-layout-split-panel">
          <div
            className="fuaran-split-pane fuaran-split-pane-left"
            style={{ flex: `${weightLeft.toFixed(6)} 1 0` }}
          >
            {left}
          </div>
          <div
            className="fuaran-split-pane fuaran-split-pane-right"
            style={{ flex: `${weightRight.toFixed(6)} 1 0` }}
          >
            {right}
          </div>
        </div>
      );
    }

    case 'Tabs':
      return renderTabs(ctx, parentNodeId, layout.spec);

    case 'SummaryList':
      return (
        <section className="fuaran-layout-summary-list">
          {layout.spec.heading !== undefined && (
            <header className="fuaran-summary-list-heading">
              {renderText(ctx.sources, layout.spec.heading)}
            </header>
          )}
          <div className="fuaran-summary-list-body">
            {renderChildren(ctx, layout.spec.children)}
          </div>
        </section>
      );

    case 'Disclosure': {
      const resolvedOpen = tryResolve(ctx.sources, layout.spec.open) ?? layout.spec.defaultOpen;
      const onToggle = layout.spec.onToggle;
      const openBinding = layout.spec.open;
      return (
        <details
          className="fuaran-layout-disclosure"
          open={resolvedOpen}
          onToggle={(e) => {
            const target = e.currentTarget as HTMLDetailsElement;
            // Phase 426: the closure wins; an omitted handler writes the new
            // open value back to a writable `open` binding.
            if (onToggle !== undefined) runAction(ctx, onToggle(target.open));
            else writeBackTo(ctx, openBinding, target.open);
          }}
        >
          <summary className="fuaran-disclosure-summary">
            {renderText(ctx.sources, layout.spec.heading)}
          </summary>
          <div className="fuaran-disclosure-body">{renderChildren(ctx, layout.spec.children)}</div>
        </details>
      );
    }

    case 'Modal': {
      // Phase 289 overlay render-fidelity contract: the overlay is ALWAYS in
      // the DOM (no React portal), positioned + z-indexed by CSS; closed = the
      // `hidden` attribute. role="dialog" + aria-modal mark the dialog. Backdrop
      // / close-button click fire onDismiss (client only). Body order: heading,
      // dismiss button, then the children body — parity-locked with F#.
      const isOpen = tryResolve(ctx.sources, layout.spec.open) === true;
      const onDismiss = layout.spec.onDismiss;
      const modalOpenBinding = layout.spec.open;
      // Phase 426: the wire-survivable action wins; an omitted `onDismiss`
      // writes `false` back to a writable `open` binding — a decoded
      // dismissable modal closes itself with zero host code.
      const dismiss = (): void => {
        if (onDismiss !== undefined) runAction(ctx, onDismiss);
        else writeBackTo(ctx, modalOpenBinding, false);
      };
      // Phase 1119 — the modality selects WHICH overlay this is. A Popover
      // takes the whole `fuaran-popover` class family rather than a modifier on
      // the modal's: the class vocabulary is parity-locked across every host
      // tier, and a modifier that changed what `fuaran-modal-*` MEANS would
      // silently re-style every existing modal on a host that adopted it.
      // Every emitted class name is a LITERAL at its call site, never composed
      // from a family prefix: the class vocabulary is parity-locked across the
      // host tiers and read out of the source, so a composed name is invisible
      // to the machinery that keeps the lock.
      const surfaceChildren = (
        headingClass: string,
        dismissClass: string,
        bodyClass: string,
        headingId?: string,
      ): ReactElement => (
        <>
          {layout.spec.heading !== undefined && (
            <h2 {...(headingId !== undefined ? { id: headingId } : {})} className={headingClass}>
              {renderText(ctx.sources, layout.spec.heading)}
            </h2>
          )}
          {layout.spec.dismissable && (
            <button
              className={dismissClass}
              type="button"
              aria-label="Close"
              onClick={() => dismiss()}
            >
              ×
            </button>
          )}
          <div className={bodyClass}>{renderChildren(ctx, layout.spec.children)}</div>
        </>
      );
      const portalContainer =
        typeof document !== 'undefined' ? (ctx.overlayPortalContainer ?? null) : null;
      const scopedDecls = themeScopeDeclarations(ctx.activeThemeScope);
      let overlayStyle: CSSProperties | undefined;
      if (portalContainer !== null && ctx.rootTheme !== undefined) {
        const merged: Record<string, string> = themeToStyle(ctx.rootTheme);
        for (const [k, v] of scopedDecls) merged[k] = v;
        overlayStyle = merged as CSSProperties;
      } else if (scopedDecls.length > 0) {
        overlayStyle = Object.fromEntries(scopedDecls) as CSSProperties;
      }
      if (layout.spec.modality === 'Popover') {
        // No scrim wrapper, no backdrop click and NO `aria-modal` — that
        // attribute asserts the rest of the page is inert, which here is false,
        // and it is omitted entirely rather than emitted as "false" (already the
        // ARIA default, so writing it would claim a denial nobody made). The
        // dialog role is kept: a dialog that does not block is exactly what
        // ARIA's non-modal dialog is. Placement and light dismiss are attached
        // to the mounted element by `PopoverSurface`, so the rendered markup is
        // byte-identical to the server's and hydration finds the DOM it expects.
        const popoverEl = (
          <PopoverSurface
            hidden={!isOpen}
            {...(layout.spec.anchor !== undefined ? { anchor: layout.spec.anchor } : {})}
            dismissable={layout.spec.dismissable}
            onDismiss={dismiss}
            {...(overlayStyle !== undefined ? { style: overlayStyle } : {})}
          >
            <div className="fuaran-popover-surface" role="dialog">
              {surfaceChildren(
                'fuaran-popover-heading',
                'fuaran-popover-dismiss',
                'fuaran-popover-body',
              )}
            </div>
          </PopoverSurface>
        );
        return portalContainer !== null ? createPortal(popoverEl, portalContainer) : popoverEl;
      }
      // Phase 2877 — `.fuaran-modal-dialog` is the single semantic dialog
      // element carrying role, `aria-modal`, accessible name, and forwarded
      // `semanticAttrs`; `.fuaran-node` and `.fuaran-modal-overlay` stay plain
      // containers.
      const {
        role: forwardedRole,
        'aria-modal': forwardedAriaModal,
        ...remainingSemanticAttrs
      } = semanticAttrs;
      const roleValue = forwardedRole ?? 'dialog';
      const ariaModalValue = forwardedAriaModal ?? 'true';
      const hasExplicitName =
        'aria-label' in remainingSemanticAttrs || 'aria-labelledby' in remainingSemanticAttrs;
      const headingId =
        layout.spec.heading !== undefined && !hasExplicitName
          ? `${parentNodeId}-heading`
          : undefined;
      const dialogProps: Record<string, string> = {
        role: roleValue,
        'aria-modal': ariaModalValue,
        ...(headingId !== undefined ? { 'aria-labelledby': headingId } : {}),
        ...remainingSemanticAttrs,
      };
      const modalEl = (
        <div
          className="fuaran-modal-overlay"
          {...(!isOpen ? { hidden: true } : {})}
          {...(overlayStyle !== undefined ? { style: overlayStyle } : {})}
          onClick={(e) => {
            // Phase 2572 — light dismiss on the BACKDROP only: a click inside the
            // dialog bubbles here too, and must not close it.
            if (layout.spec.dismissable && e.target === e.currentTarget) dismiss();
          }}
        >
          <div className="fuaran-modal-dialog" {...dialogProps}>
            {surfaceChildren(
              'fuaran-modal-heading',
              'fuaran-modal-dismiss',
              'fuaran-modal-body',
              headingId,
            )}
          </div>
        </div>
      );
      return portalContainer !== null ? createPortal(modalEl, portalContainer) : modalEl;
    }

    case 'ScrollArea': {
      // Phase 289 + Phase 3180 — overflow/scroll container with optional followEnd pin.
      const axisClass =
        layout.spec.orientation === 'Horizontal'
          ? 'fuaran-scrollarea fuaran-scrollarea-horizontal'
          : layout.spec.orientation === 'Both'
            ? 'fuaran-scrollarea fuaran-scrollarea-both'
            : 'fuaran-scrollarea fuaran-scrollarea-vertical';
      const style: Record<string, string> = {};
      if (layout.spec.maxHeight !== undefined) style['maxHeight'] = `${layout.spec.maxHeight}px`;
      if (layout.spec.maxWidth !== undefined) style['maxWidth'] = `${layout.spec.maxWidth}px`;
      return (
        <ScrollAreaContainer
          axisClass={axisClass}
          followEnd={layout.spec.followEnd === true}
          style={Object.keys(style).length > 0 ? style : undefined}
        >
          {renderChildren(ctx, layout.spec.children)}
        </ScrollAreaContainer>
      );
    }

    case 'Stepper': {
      const activeIndex =
        tryResolveFieldValue((held) => held as number, ctx.sources, layout.spec.activeStep) ?? 0;
      const children = layout.spec.children;
      const activeChild = children[activeIndex];
      // A step-header click fires `onSelect(i)` when a handler is present;
      // omitted (Phase 1962), it writes the clicked index back to a writable
      // `activeStep` binding — the write-back default, mirroring tabs.
      const stepperSpec = layout.spec;
      const dispatchStep = (i: number): void => {
        if (stepperSpec.onSelect !== undefined) runAction(ctx, stepperSpec.onSelect(i));
        else writeBackTo(ctx, stepperSpec.activeStep, i);
      };
      return (
        <div className="fuaran-layout-stepper">
          <ol className="fuaran-stepper-numbers">
            {children.map((_, i) => (
              <li
                key={i}
                className={
                  i === activeIndex
                    ? 'fuaran-stepper-step fuaran-stepper-step-active'
                    : 'fuaran-stepper-step'
                }
                onClick={() => dispatchStep(i)}
              >
                {i + 1}
              </li>
            ))}
          </ol>
          <div className="fuaran-stepper-body">
            {activeChild !== undefined ? renderNode(ctx, activeChild) : null}
          </div>
        </div>
      );
    }
  }
};

// ─── Tabs (Phase 69 — explicit headers + ARIA tablist + keyboard nav + tags) ──

interface PerTab {
  readonly label: string;
  readonly icon: string | undefined;
  readonly disabled: boolean;
}

const renderTabs = <TMsg,>(
  ctx: RenderContext<TMsg>,
  parentNodeId: string,
  spec: Extract<LayoutKind<TMsg>, { kind: 'Tabs' }>['spec'],
): ReactElement => {
  const labelFromChild = (child: Node<TMsg>): string => {
    if (
      child.kind.kind === 'Layout' &&
      child.kind.layout.kind === 'Box' &&
      child.kind.layout.spec.heading !== undefined
    ) {
      return renderText(ctx.sources, child.kind.layout.spec.heading);
    }
    return child.id;
  };

  const perTab: PerTab[] =
    spec.tabHeaders !== undefined
      ? spec.tabHeaders.map((h: TabHeader) => ({
          label: renderText(ctx.sources, h.label),
          icon: h.icon,
          disabled:
            (h.disabled !== undefined ? tryResolve(ctx.sources, h.disabled) : undefined) ?? false,
        }))
      : spec.children.map((child) => ({
          label: labelFromChild(child),
          icon: undefined,
          disabled: false,
        }));

  const orientationClass =
    spec.orientation === 'Vertical' ? 'fuaran-tabs-vertical' : 'fuaran-tabs-horizontal';
  const isVertical = spec.orientation === 'Vertical';

  const resolvedFromTag = ((): number | undefined => {
    if (spec.tabTags !== undefined && spec.activeTag !== undefined) {
      const tag = tryResolve(ctx.sources, spec.activeTag);
      if (tag !== undefined) {
        const idx = spec.tabTags.indexOf(tag);
        return idx >= 0 ? idx : undefined;
      }
    }
    return undefined;
  })();

  const rawIndex =
    resolvedFromTag ??
    tryResolveFieldValue((held) => held as number, ctx.sources, spec.activeIndex) ??
    0;
  const activeIndex = Math.min(Math.max(0, rawIndex), Math.max(0, spec.children.length - 1));
  const activeChild = spec.children[activeIndex] ?? spec.children[0];

  const tabId = (i: number): string => `${parentNodeId}-tab-${i}`;
  const panelId = (i: number): string => `${parentNodeId}-panel-${i}`;

  // Phase 426: an omitted `onSelect` writes the clicked index back to a
  // writable `activeIndex` binding (the write-back default), and an omitted
  // `onSelectTag` with a populated tag overlay writes the clicked tag back to
  // a writable `activeTag` binding — so decoded tabs switch panes with zero
  // host code. Present closures dispatch exactly as before.
  const dispatchTabIndex = (i: number): void => {
    if (spec.onSelect !== undefined) runAction(ctx, spec.onSelect(i));
    else writeBackTo(ctx, spec.activeIndex, i);
    if (spec.tabTags !== undefined) {
      const tag = spec.tabTags[i];
      if (tag !== undefined) {
        if (spec.onSelectTag !== undefined) runAction(ctx, spec.onSelectTag(tag));
        else if (spec.activeTag !== undefined) writeBackTo(ctx, spec.activeTag, tag);
      }
    }
  };

  const nextEnabledIndex = (start: number, dir: number): number => {
    const n = perTab.length;
    if (n === 0) return 0;
    let visited = 0;
    let idx = start;
    while (visited < n) {
      const candidate = (((idx + dir) % n) + n) % n;
      if (!perTab[candidate]?.disabled) return candidate;
      idx = candidate;
      visited += 1;
    }
    return start;
  };
  const firstEnabledIndex = (): number => {
    const i = perTab.findIndex((t) => !t.disabled);
    return i >= 0 ? i : 0;
  };
  const lastEnabledIndex = (): number => {
    for (let i = perTab.length - 1; i >= 0; i--) if (!perTab[i]?.disabled) return i;
    return Math.max(0, perTab.length - 1);
  };

  const focusTab = (i: number): void => {
    if (typeof document !== 'undefined') {
      const el = document.getElementById(tabId(i));
      if (el) el.focus();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const prevKey = isVertical ? 'ArrowUp' : 'ArrowLeft';
    const nextKey = isVertical ? 'ArrowDown' : 'ArrowRight';
    let target: number | undefined;
    if (e.key === prevKey) target = nextEnabledIndex(activeIndex, -1);
    else if (e.key === nextKey) target = nextEnabledIndex(activeIndex, 1);
    else if (e.key === 'Home') target = firstEnabledIndex();
    else if (e.key === 'End') target = lastEnabledIndex();
    else if (e.key === 'Enter' || e.key === ' ') target = activeIndex;
    if (target !== undefined) {
      e.preventDefault();
      dispatchTabIndex(target);
      focusTab(target);
    }
  };

  return (
    <div className={`fuaran-layout-tabs ${orientationClass}`}>
      <div
        className="fuaran-tabs-bar"
        role="tablist"
        aria-orientation={isVertical ? 'vertical' : 'horizontal'}
        onKeyDown={handleKeyDown}
      >
        {perTab.map((t, i) => {
          const isActive = i === activeIndex;
          const cls = [
            'fuaran-tab',
            isActive ? 'fuaran-tab-active' : '',
            t.disabled ? 'fuaran-tab-disabled' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const buttonProps: Record<string, unknown> = {
            id: tabId(i),
            className: cls,
            role: 'tab',
            'aria-selected': isActive ? 'true' : 'false',
            'aria-controls': panelId(i),
            tabIndex: isActive ? 0 : -1,
            'data-tab-index': i,
            onClick: () => {
              if (!t.disabled) dispatchTabIndex(i);
            },
          };
          if (t.disabled) {
            buttonProps['aria-disabled'] = 'true';
            buttonProps['disabled'] = true;
          }
          return (
            <button key={i} {...buttonProps}>
              {t.icon !== undefined && iconHook('fuaran-tab-icon', t.icon)}
              <span className="fuaran-tab-label">{t.label}</span>
            </button>
          );
        })}
      </div>
      <div className="fuaran-tabs-panels">
        {activeChild !== undefined ? (
          <div
            id={panelId(activeIndex)}
            role="tabpanel"
            aria-labelledby={tabId(activeIndex)}
            tabIndex={0}
            className="fuaran-tabs-panel"
          >
            {renderNode(ctx, activeChild)}
          </div>
        ) : null}
      </div>
    </div>
  );
};
