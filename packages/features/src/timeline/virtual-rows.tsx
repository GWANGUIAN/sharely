import {
  defaultRangeExtractor,
  type Range,
  useVirtualizer,
  useWindowVirtualizer,
  type Virtualizer,
} from "@tanstack/react-virtual";
import {
  type FocusEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useScrollElement } from "../app/scroll-area.tsx";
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

/** Draws only the rows near the screen. The whole screen scrolls, not a box inside it. */
export function VirtualRows(props: VirtualRowsProps) {
  const scroller = useScrollElement();
  return scroller ? <RowsInElement {...props} scroller={scroller} /> : <RowsInPage {...props} />;
}

function RowsInPage(props: VirtualRowsProps) {
  const list = useRef<HTMLUListElement>(null);
  const { margin, focused, ...options } = useRowOptions(props.rows, list, null);
  const virtualizer = useWindowVirtualizer<HTMLLIElement>({
    ...options,
    scrollMargin: margin,
    // Keeps what the person reads in place while new items come in above it.
    anchorTo: globalThis.scrollY > margin ? "end" : "start",
  });
  return <Rows {...props} {...{ list, margin, focused, virtualizer }} />;
}

function RowsInElement({ scroller, ...props }: VirtualRowsProps & { scroller: HTMLElement }) {
  const list = useRef<HTMLUListElement>(null);
  const { margin, focused, ...options } = useRowOptions(props.rows, list, scroller);
  const virtualizer = useVirtualizer<HTMLElement, HTMLLIElement>({
    ...options,
    getScrollElement: () => scroller,
    scrollMargin: margin,
    anchorTo: scroller.scrollTop > margin ? "end" : "start",
  });
  return <Rows {...props} {...{ list, margin, focused, virtualizer }} />;
}

function useRowOptions(
  rows: readonly TimelineRow[],
  list: RefObject<HTMLElement | null>,
  scroller: HTMLElement | null,
) {
  const margin = useDistanceFromTop(list, scroller);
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
  return {
    ...{ margin, focused, rangeExtractor },
    count: rows.length,
    estimateSize: (index: number) => HEIGHTS[rows[index]?.type ?? "entry"],
    getItemKey: (index: number) => rows[index]?.key ?? index,
    overscan: OVERSCAN,
    useFlushSync: false,
  };
}

interface RowsProps extends VirtualRowsProps {
  list: RefObject<HTMLUListElement | null>;
  margin: number;
  /** Key of the row that has the focus. */
  focused: RefObject<string | null>;
  virtualizer: Virtualizer<Window, HTMLLIElement> | Virtualizer<HTMLElement, HTMLLIElement>;
}

function Rows({ rows, children, target, list, margin, focused, virtualizer }: RowsProps) {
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
function useDistanceFromTop(
  list: RefObject<HTMLElement | null>,
  scroller: HTMLElement | null,
): number {
  const [distance, setDistance] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const top = list.current?.getBoundingClientRect().top ?? 0;
      const start = scroller ? scroller.getBoundingClientRect().top - scroller.scrollTop : -scrollY;
      setDistance(Math.round(top - start));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller?.firstElementChild ?? document.body);
    return () => observer.disconnect();
  }, [list, scroller]);
  return distance;
}
