"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";

/**
 * Shared hover state, so the map, the priority list and the score bars all
 * respond to the same pointer.
 *
 * Only values that change at human speed live in React state. The cursor
 * tooltip's position is deliberately kept out: it is written straight to the
 * DOM through a ref, so moving the mouse never re-renders 203 regions.
 */

export interface TipField {
  label: string;
  value: string;
}

interface TipPayload {
  title: string;
  subtitle?: string;
  fields: TipField[];
  caveat?: string;
}

interface LinkedHoverValue {
  /** The region under the pointer, from the map or the list. */
  focused: string | null;
  /** Regions sharing a border with the focused one. */
  neighbours: string[];
  /** Set the focus, with the neighbour list for the focused region. */
  setFocus: (regionId: string | null, neighbours?: string[]) => void;
  /** Component key isolated across the whole view, or null. */
  isolated: string | null;
  setIsolated: (key: string | null) => void;
  /** Show or move the cursor tooltip. */
  showTip: (payload: TipPayload | null) => void;
  tipRef: React.RefObject<HTMLDivElement | null>;
}

const Context = createContext<LinkedHoverValue | null>(null);

export function useLinkedHover(): LinkedHoverValue {
  const value = useContext(Context);
  if (!value) {
    throw new Error("useLinkedHover must be used inside LinkedHoverProvider");
  }
  return value;
}

export function LinkedHoverProvider({ children }: { children: ReactNode }) {
  const [focused, setFocused] = useState<string | null>(null);
  const [neighbours, setNeighbours] = useState<string[]>([]);
  const [isolated, setIsolated] = useState<string | null>(null);

  const tipRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const frame = useRef<number | null>(null);
  const visible = useRef(false);

  const setFocus = useCallback(
    (regionId: string | null, nextNeighbours: string[] = []) => {
      setFocused(regionId);
      setNeighbours(regionId ? nextNeighbours : []);
    },
    [],
  );

  // Follow the pointer without re-rendering: one rAF-throttled transform.
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.current = { x: event.clientX, y: event.clientY };
      if (frame.current !== null || !visible.current) return;
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        const node = tipRef.current;
        if (!node) return;
        const { x, y } = pointer.current;
        const width = node.offsetWidth || 240;
        const height = node.offsetHeight || 120;
        // Flip before the edge so the tooltip never leaves the viewport and
        // never sits over the thing it describes.
        const left =
          x + 18 + width > window.innerWidth ? x - width - 18 : x + 18;
        const top =
          y + 16 + height > window.innerHeight ? y - height - 16 : y + 16;
        node.style.transform = `translate3d(${Math.max(8, left)}px, ${Math.max(8, top)}px, 0)`;
      });
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  const showTip = useCallback((payload: TipPayload | null) => {
    const node = tipRef.current;
    const content = contentRef.current;
    if (!node || !content) return;

    // On a touch screen there is no pointer to move away, so a cursor tooltip
    // would stick and cover the content it describes. The side panel carries
    // the same information there.
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(hover: none)").matches
    ) {
      node.dataset.shown = "false";
      visible.current = false;
      return;
    }

    if (!payload) {
      visible.current = false;
      node.dataset.shown = "false";
      return;
    }

    // Written as DOM rather than React children: this runs on every region
    // the pointer crosses.
    const fields = payload.fields
      .map(
        (field) =>
          `<div class="tip-row"><span class="tip-key">${escapeHtml(field.label)}</span>` +
          `<span class="tip-val">${escapeHtml(field.value)}</span></div>`,
      )
      .join("");

    content.innerHTML =
      `<div class="tip-title">${escapeHtml(payload.title)}</div>` +
      (payload.subtitle
        ? `<div class="tip-sub">${escapeHtml(payload.subtitle)}</div>`
        : "") +
      (fields ? `<div class="tip-fields">${fields}</div>` : "") +
      (payload.caveat
        ? `<div class="tip-caveat">${escapeHtml(payload.caveat)}</div>`
        : "");

    visible.current = true;
    node.dataset.shown = "true";
  }, []);

  const value = useMemo(
    () => ({
      focused,
      neighbours,
      setFocus,
      isolated,
      setIsolated,
      showTip,
      tipRef,
    }),
    [focused, neighbours, setFocus, isolated, showTip],
  );

  return (
    <Context.Provider value={value}>
      {children}
      <div ref={tipRef} className="cursor-tip" data-shown="false" aria-hidden>
        <div ref={contentRef} className="tip-card" />
      </div>
    </Context.Provider>
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Fade-and-rise as the element scrolls into view. */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (
      typeof window === "undefined" ||
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      node.dataset.shown = "true";
      return;
    }

    node.classList.add("reveal");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            window.setTimeout(() => {
              node.dataset.shown = "true";
            }, delay);
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.04 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [delay]);

  return (
    <div ref={ref} className={className} data-shown="false">
      {children}
    </div>
  );
}
