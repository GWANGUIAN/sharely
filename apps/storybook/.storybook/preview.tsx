import { type Locale, translate } from "@sharely/i18n";
import { ToastProvider } from "@sharely/ui";
import addonA11y from "@storybook/addon-a11y";
import addonDocs from "@storybook/addon-docs";
import { definePreview } from "@storybook/react-vite";
import { configure } from "storybook/test";
import "./preview.css";

// The devices of the flows talk to each other for real, which takes a moment.
configure({ asyncUtilTimeout: 5_000 });

const toLocale = (value: unknown): Locale => (value === "en" ? "en" : "ko");

export default definePreview({
  addons: [addonDocs(), addonA11y()],
  parameters: {
    layout: "fullscreen",
    a11y: { test: "error" },
  },
  initialGlobals: {
    theme: import.meta.env.VITE_THEME ?? "dark",
    locale: "ko",
  },
  globalTypes: {
    theme: {
      toolbar: { title: "Theme", icon: "mirror", items: ["dark", "light"], dynamicTitle: true },
    },
    locale: {
      toolbar: { title: "Language", icon: "globe", items: ["ko", "en"], dynamicTitle: true },
    },
  },
  decorators: [
    (Story, { globals, parameters }) => {
      const locale = toLocale(globals.locale);
      // On the root element because dialogs and toasts are rendered outside the story.
      document.documentElement.dataset.theme = globals.theme;
      document.documentElement.lang = locale;
      // The app brings its own. Two would have the same name for a screen reader.
      if (parameters.hasOwnToasts === true) return <Story />;
      return (
        <ToastProvider
          label={translate(locale, "common.notification")}
          closeLabel={translate(locale, "common.close")}
        >
          <Story />
        </ToastProvider>
      );
    },
  ],
});
