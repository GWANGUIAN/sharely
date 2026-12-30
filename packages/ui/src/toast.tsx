import { Check, CircleAlert, Info, X } from "lucide-react";
import { Toast as Primitive } from "radix-ui";
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";
import { cx } from "./cx.ts";
import { Spinner } from "./spinner.tsx";

const tones = {
  info: { className: "bg-accent-soft text-accent-text", icon: <Info /> },
  success: { className: "bg-success-soft text-success-text", icon: <Check /> },
  danger: { className: "bg-danger-soft text-danger-text", icon: <CircleAlert /> },
  progress: { className: "bg-accent-soft text-accent-text", icon: <Spinner /> },
} as const;

/** Toasts with a button stay longer because people need time to read and reach it. */
const DURATION = { plain: 4000, withAction: 10_000 };
const VISIBLE_TOASTS = 3;

export interface ToastMessage {
  title: string;
  description?: string;
  tone?: keyof typeof tones;
  /** `hint` tells screen reader users how to do the same thing without this toast. */
  action?: { label: string; hint: string; onPress: () => void };
  /** Milliseconds. Hovering or focusing the toast pauses it. */
  duration?: number;
  /** It is gone: time ran out, someone closed it or used its button, or newer ones took its place. */
  onClose?: () => void;
}

type ShownToast = ToastMessage & { id: number };
type ShowToast = (message: ToastMessage) => void;

const ToastContext = createContext<ShowToast | null>(null);

export interface ToastProviderProps {
  /** Screen reader name of one notification and of the area that holds them. */
  label: string;
  closeLabel: string;
  children: ReactNode;
}

export function ToastProvider({ label, closeLabel, children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<readonly ShownToast[]>([]);
  // The latest list, so that each toast ends exactly once however quickly they follow.
  const latest = useRef<readonly ShownToast[]>([]);
  const nextId = useRef(0);
  const keep = useCallback((next: readonly ShownToast[]) => {
    const gone = latest.current.filter((toast) => !next.includes(toast));
    latest.current = next;
    setToasts(next);
    for (const toast of gone) toast.onClose?.();
  }, []);
  const show = useCallback<ShowToast>(
    (message) => {
      const toast = { ...message, id: nextId.current++ };
      keep([...latest.current, toast].slice(-VISIBLE_TOASTS));
    },
    [keep],
  );
  const remove = (id: number) => keep(latest.current.filter((toast) => toast.id !== id));

  return (
    <ToastContext value={show}>
      <Primitive.Provider label={label} swipeDirection="right">
        {children}
        {toasts.map(({ id, onClose: _, ...message }) => (
          <ToastItem key={id} {...message} closeLabel={closeLabel} onClosed={() => remove(id)} />
        ))}
        <Primitive.Viewport
          label={`${label} ({hotkey})`}
          className="fixed inset-x-4 bottom-[calc(16px+var(--toast-lift,0px))] z-50 flex flex-col gap-2.5 outline-none sm:left-auto sm:w-96"
        />
      </Primitive.Provider>
    </ToastContext>
  );
}

/** Returns a function that shows a toast. Set `--toast-lift` on the root to clear a bottom bar. */
export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast needs a ToastProvider above it");
  return show;
}

interface ToastItemProps extends ToastMessage {
  closeLabel: string;
  onClosed: () => void;
}

function ToastItem({
  title,
  description,
  tone = "info",
  action,
  duration,
  closeLabel,
  onClosed,
}: ToastItemProps) {
  return (
    <Primitive.Root
      // Errors interrupt a screen reader, everything else waits for its turn.
      type={tone === "danger" ? "foreground" : "background"}
      duration={duration ?? (action ? DURATION.withAction : DURATION.plain)}
      onOpenChange={(open) => !open && onClosed()}
      className={cx(
        "focus-ring flex items-start gap-3 rounded-toast border border-line bg-toast-bg p-3 text-ink shadow-raised",
        "animate-rise-in motion-reduce:animate-fade-in",
        "data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform",
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          "grid size-8 shrink-0 place-items-center rounded-full *:max-h-4.5 *:max-w-5",
          tones[tone].className,
        )}
      >
        {tones[tone].icon}
      </span>
      <div className="min-w-0 flex-1 py-1.5">
        <Primitive.Title className="font-semibold text-label">{title}</Primitive.Title>
        {description && (
          <Primitive.Description className="mt-0.5 text-label text-muted">
            {description}
          </Primitive.Description>
        )}
        {action && (
          <Primitive.Action
            altText={action.hint}
            onClick={action.onPress}
            className="focus-ring -mb-1.5 -ml-2 mt-1 min-h-8 rounded-button px-2 font-semibold text-accent-text text-label hover:bg-raised-hover pointer-coarse:min-h-11"
          >
            {action.label}
          </Primitive.Action>
        )}
      </div>
      <Primitive.Close
        aria-label={closeLabel}
        className="focus-ring grid size-8 shrink-0 place-items-center rounded-button text-muted transition-colors duration-(--motion-fast) hover:bg-raised-hover hover:text-ink pointer-coarse:-my-1.5 pointer-coarse:size-11"
      >
        <X aria-hidden="true" className="size-4" />
      </Primitive.Close>
    </Primitive.Root>
  );
}
