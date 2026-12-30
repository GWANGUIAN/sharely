import { useToast } from "@sharely/ui";
import { useEffect } from "react";
import { useText } from "../locale.tsx";
import type { AppCore } from "../state/app.ts";

/** Shows what the app has to say as toasts. */
export function Notices({ app }: { app: AppCore }) {
  const text = useText();
  const show = useToast();
  useEffect(
    () =>
      app.onNotice(({ tone, say, action, onClose }) => {
        show({
          title: say(text),
          ...(tone ? { tone } : {}),
          ...(onClose ? { onClose } : {}),
          ...(action
            ? {
                action: {
                  label: action.say(text),
                  hint: action.hint(text),
                  onPress: action.run,
                },
              }
            : {}),
        });
      }),
    [app, show, text],
  );
  return null;
}
