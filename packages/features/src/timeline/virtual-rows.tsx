import { defaultRangeExtractor, type Range, useWindowVirtualizer } from "@tanstack/react-virtual";
import {
  type FocusEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { TimelineRow } from "./group-entries.ts";

const HEIGHTS = { heading: 32, entry: 68, "more-pinned": 40 } as const;
/** Rows above and below the screen, also for the next press of Tab. */
const OVERSCAN = 8;

interface VirtualRowsProps {
  rows: readonly TimelineRow[];
  children: (row: TimelineRow) => ReactNode;
  /** Scrolls this row into view when it changes. */
  target: string | null;
}

/** Draws only the rows near the screen. The whole page scrolls, not a box inside it. */
export function VirtualRows({ rows, children, target }: VirtualRowsProps) {
  const list = useRef<HTMLUListElement>(null);
  const margin = useDistanceFromTop(list);
  const focused = useRef<string | null>(null);

  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      // Without its row, the focus would jump to the start of the page.
      const kept = rows.findIndex(({ key }) => key === focused.current);
      return kept < 0 || indexes.includes(kept)
        ? indexes
        : [...indexes, kept].sort((a, b) => a - b);
    },
    [rows],
  );
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: (index) => HEIGHTS[rows[index]?.type ?? "entry"],
    getItemKey: (index) => rows[index]?.key ?? index,
    overscan: OVERSCAN,
    scrollMargin: margin,
    rangeExtractor,
    // Keeps what the person reads in place while new items come in above it.
    anchorTo: globalThis.scrollY > margin ? "end" : "start",
    useFlushSync: false,
  });

  const position = useRef({ rows, virtualizer });
  useLayoutEffect(() => {
    position.current = { rows, virtualizer };
  });
  useEffect(() => {
    const { rows: current, virtualizer: scroller } = position.current;
    const index = target === null ? -1 : current.findIndex(({ key }) => key === target);
    if (index >= 0) scroller.scrollToIndex(index, { align: "center" });
  }, [target]);

  const keepFocused = (event: FocusEvent<HTMLUListElement>) => {
    const row = event.target.closest<HTMLElement>("[data-key]");
    focused.current = row?.dataset.key ?? null;
  };
  return (
    <ul
      ref={list}
      onFocus={keepFocused}
      onBlur={() => {
        focused.current = null;
      }}
      className="relative -mx-1"
      style={{ height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map(({ key, index, start }) => {
        const row = rows[index];
        return (
          row && (
            <li
              key={key}
              ref={virtualizer.measureElement}
              data-index={index}
              data-key={row.key}
              aria-setsize={rows.length}
              aria-posinset={index + 1}
              className="absolute inset-x-1 top-0"
              style={{ transform: `translateY(${start - margin}px)` }}
            >
              {children(row)}
            </li>
          )
        );
      })}
    </ul>
  );
}

/** Of the list in the page. Changes when something above it comes or goes. */
function useDistanceFromTop(list: React.RefObject<HTMLElement | null>): number {
  const [distance, setDistance] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const top = list.current?.getBoundingClientRect().top ?? 0;
      setDistance(Math.round(top + window.scrollY));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [list]);
  return distance;
}
