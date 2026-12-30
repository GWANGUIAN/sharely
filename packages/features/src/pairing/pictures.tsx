import type { MessageKey } from "@sharely/i18n";
import { Button, Card } from "@sharely/ui";
import { useText } from "../locale.tsx";

/** Emoji look different on each system, so the name is always shown with them. */
const pictures = {
  whale: "🐳",
  cactus: "🌵",
  bike: "🚲",
  moon: "🌙",
  apple: "🍎",
  key: "🔑",
  boat: "⛵",
  umbrella: "☂️",
  cat: "🐱",
} as const;

export type Picture = keyof typeof pictures;
export type PictureSet = readonly [Picture, Picture, Picture];

function PictureRow({ set }: { set: PictureSet }) {
  const text = useText();
  return (
    <span className="flex justify-center gap-5">
      {set.map((picture) => (
        <span key={picture} className="flex w-16 flex-col items-center gap-1">
          <span aria-hidden="true" className="text-display">
            {pictures[picture]}
          </span>
          <span className="text-label">{text(`picture.${picture}` satisfies MessageKey)}</span>
        </span>
      ))}
    </span>
  );
}

/** On the new device, while the other device is asked to pick the same pictures. */
export function PicturesToMatch({ set, onCancel }: { set: PictureSet; onCancel: () => void }) {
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

export interface PicturePickerProps {
  device: string;
  choices: readonly PictureSet[];
  /** `null` when none of the choices match. */
  onPick: (set: PictureSet | null) => void;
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
