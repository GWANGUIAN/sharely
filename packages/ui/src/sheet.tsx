import { Dialog as Primitive } from "radix-ui";
import { cx } from "./cx.ts";
import { DialogBody, type DialogBodyProps, descriptionAttributes } from "./dialog-body.tsx";

export const Sheet = Primitive.Root;
export const SheetTrigger = Primitive.Trigger;
export const SheetClose = Primitive.Close;

export interface SheetContentProps extends DialogBodyProps {
  className?: string;
}

/** Comes up from the bottom on a phone and in from the right on a wider screen. */
export function SheetContent({ className, ...body }: SheetContentProps) {
  return (
    <Primitive.Portal>
      {/* Safari on iPhone sends no click, which closes it, to what does not look clickable. */}
      <Primitive.Overlay className="pointer-coarse:cursor-pointer fixed inset-x-0 top-(--title-bar) bottom-0 z-40 bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <Primitive.Content
        {...descriptionAttributes(body.description)}
        className={cx(
          "fixed z-40 overflow-y-auto border-line bg-dialog-bg p-6 text-ink shadow-dialog outline-none",
          "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-dialog border-t pb-[max(24px,env(safe-area-inset-bottom))]",
          "sm:top-(--title-bar) sm:right-0 sm:bottom-0 sm:left-auto sm:max-h-none sm:w-100 sm:rounded-t-none sm:rounded-l-dialog sm:border-t-0 sm:border-l",
          "data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in",
          "motion-safe:data-[state=closed]:animate-down-out motion-safe:data-[state=open]:animate-up-in",
          "motion-safe:sm:data-[state=closed]:animate-right-out motion-safe:sm:data-[state=open]:animate-left-in",
          className,
        )}
      >
        <DialogBody {...body} />
      </Primitive.Content>
    </Primitive.Portal>
  );
}
