import { createContext, type ReactNode, useContext, useState } from "react";

const ScrollContext = createContext<HTMLElement | null>(null);

/** What scrolls the screen. Null means that the whole page does. */
export const useScrollElement = () => useContext(ScrollContext);

/** Below a title bar, so that the scroll bar does not run past the buttons of the window. */
export function ScreenScrollArea({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  return (
    <div ref={setElement} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ScrollContext value={element}>{children}</ScrollContext>
    </div>
  );
}
