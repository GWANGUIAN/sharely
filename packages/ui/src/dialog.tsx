import { Dialog as Primitive } from "radix-ui";
import { cx } from "./cx.ts";
import { DialogBody, type DialogBodyProps, descriptionAttributes } from "./dialog-body.tsx";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export interface DialogContentProps extends DialogBodyProps {
  className?: string;
}

export function DialogContent({ className, ...body }: DialogContentProps) {
  return (
    <Primitive.Portal>
      {/* Safari on iPhone sends no click, which closes it, to what does not look clickable. */}
      <Primitive.Overlay className="pointer-coarse:cursor-pointer fixed inset-x-0 top-(--title-bar) bottom-0 z-40 grid place-items-center overflow-y-auto bg-scrim p-4 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
        <Primitive.Content
          {...descriptionAttributes(body.description)}
          className={cx(
            "relative w-full max-w-110 rounded-dialog border border-line bg-dialog-bg p-6 text-ink shadow-dialog outline-none",
            "data-[state=closed]:animate-sink-out data-[state=open]:animate-rise-in motion-reduce:data-[state=closed]:animate-fade-out motion-reduce:data-[state=open]:animate-fade-in",
            className,
          )}
        >
          <DialogBody {...body} />
        </Primitive.Content>
      </Primitive.Overlay>
    </Primitive.Portal>
  );
}
