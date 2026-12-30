import type { Pictures } from "@sharely/client";
import { pictureOf } from "@sharely/i18n";
import { Button, Card } from "@sharely/ui";
import { useLocale, useText } from "../locale.tsx";

function PictureRow({ set }: { set: Pictures }) {
  const locale = useLocale();
  return (
    <span className="flex justify-center gap-5">
      {set.map((number, place) => {
        const { emoji, name } = pictureOf(number, locale);
        return (
          // By place: a picture can come twice, and never moves.
          <span key={place} className="flex w-20 flex-col items-center gap-1">
            <span aria-hidden="true" className="text-display">
              {emoji}
            </span>
            <span className="text-label">{name}</span>
          </span>
        );
      })}
    </span>
  );
}

export interface PicturesToMatchProps {
  set: Pictures;
  onCancel: () => void;
}

/** On the new device, while the other device is asked to pick the same pictures. */
export function PicturesToMatch({ set, onCancel }: PicturesToMatchProps) {
  const text = useText();
  return (
    <div className="mx-auto flex w-full max-w-100 flex-col gap-6 px-5 py-10 text-center">
      <h1 className="font-semibold text-title">{text("pictures.showTitle")}</h1>
      <Card>
        <PictureRow set={set} />
      </Card>
      <p role="status" className="text-body text-muted">
        {text("pictures.showBody")}
      </p>
      <Button variant="ghost" className="self-center" onClick={onCancel}>
        {text("common.cancel")}
      </Button>
    </div>
  );
}

/**
 * On the new device, at the end. The answer has to come from the person: a relay that plays the
 * other device could otherwise pull this one into its own space.
 */
export function ConfirmConnection({ onAnswer }: { onAnswer: (isConnected: boolean) => void }) {
  const text = useText();
  return (
    <div className="mx-auto flex w-full max-w-100 flex-col gap-6 px-5 py-10 text-center">
      <div role="status">
        <h1 className="font-semibold text-title">{text("pictures.askTitle")}</h1>
        <p className="mt-2 text-body text-muted">{text("pictures.askBody")}</p>
      </div>
      <div className="flex flex-col gap-2.5">
        <Button variant="primary" size="lg" onClick={() => onAnswer(true)}>
          {text("pictures.yes")}
        </Button>
        <Button size="lg" onClick={() => onAnswer(false)}>
          {text("pictures.no")}
        </Button>
      </div>
    </div>
  );
}

export interface PicturePickerProps {
  device: string;
  choices: readonly Pictures[];
  /** `null` when none of the choices match. */
  onPick: (set: Pictures | null) => void;
}

/** On the device that is already connected. Picking makes people look, unlike an OK button. */
export function PicturePicker({ device, choices, onPick }: PicturePickerProps) {
  const text = useText();
  return (
    <div className="mx-auto flex w-full max-w-100 flex-col gap-4">
      <div className="text-center" role="status">
        <h2 className="font-semibold text-heading">{text("pictures.pickTitle", { device })}</h2>
        <p className="mt-1.5 text-body text-muted">{text("pictures.pickBody")}</p>
      </div>
      <ul className="flex flex-col gap-2.5">
        {choices.map((set) => (
          <li key={set.join()}>
            <Card asChild interactive className="py-3">
              <button type="button" onClick={() => onPick(set)}>
                <PictureRow set={set} />
              </button>
            </Card>
          </li>
        ))}
      </ul>
      <Button onClick={() => onPick(null)}>{text("pictures.none")}</Button>
    </div>
  );
}
