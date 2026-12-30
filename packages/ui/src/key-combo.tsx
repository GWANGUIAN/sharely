import { Fragment } from "react";

export interface KeyComboProps {
  /** Key names in the order they are pressed, for example `["Ctrl", "Shift", "C"]`. */
  keys: readonly string[];
}

export function KeyCombo({ keys }: KeyComboProps) {
  return (
    <kbd>
      {keys.map((key, index) => (
        <Fragment key={key}>
          {index > 0 && "+"}
          <kbd>{key}</kbd>
        </Fragment>
      ))}
    </kbd>
  );
}
