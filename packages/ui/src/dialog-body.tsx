import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type { ReactNode } from "react";

export interface DialogBodyProps {
  title: string;
  description?: string;
  /** Screen reader name of the close button. */
  closeLabel: string;
  /** Buttons, with the main action last. On narrow screens the main action comes first. */
  actions?: ReactNode;
  children?: ReactNode;
}

/** Radix warns about a missing description unless this is explicitly undefined. */
export const descriptionAttributes = (description: string | undefined) =>
  description ? {} : { "aria-describedby": undefined };

/** The inside of a `Dialog` or `Sheet`. */
export function DialogBody({ title, description, closeLabel, actions, children }: DialogBodyProps) {
  return (
    <>
      <Primitive.Title className="pr-10 font-semibold text-title">{title}</Primitive.Title>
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
    </>
  );
}
