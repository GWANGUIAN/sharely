import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export interface DialogContentProps {
  title: string;
  description?: string;
  /** Screen reader name of the close button. */
  closeLabel: string;
  /** Buttons, with the main action last. On narrow screens the main action comes first. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function DialogContent({
  title,
  description,
  closeLabel,
  actions,
  className,
  children,
}: DialogContentProps) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-scrim p-4 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
        <Primitive.Content
          // Radix warns about a missing description unless this is explicitly undefined.
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cx(
            "relative w-full max-w-110 rounded-dialog border border-line bg-dialog-bg p-6 text-ink shadow-dialog outline-none",
            "data-[state=closed]:animate-sink-out data-[state=open]:animate-rise-in motion-reduce:data-[state=closed]:animate-fade-out motion-reduce:data-[state=open]:animate-fade-in",
            className,
          )}
        >
          <Primitive.Title className="pr-10 font-bold font-title text-title">
            {title}
          </Primitive.Title>
          {description && (
            <Primitive.Description className="mt-2 text-body text-muted">
              {description}
            </Primitive.Description>
          )}
          {children && <div className="mt-5">{children}</div>}
          {actions && (
            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              {actions}
            </div>
          )}
          {/* Last in the order so that focus starts on the content. */}
          <Primitive.Close
            aria-label={closeLabel}
            className="focus-ring absolute top-4 right-4 grid size-10 place-items-center rounded-button text-muted transition-colors duration-(--motion-fast) hover:bg-raised-hover hover:text-ink pointer-coarse:size-11"
          >
            <X aria-hidden="true" className="size-5" />
          </Primitive.Close>
        </Primitive.Content>
      </Primitive.Overlay>
    </Primitive.Portal>
  );
}
