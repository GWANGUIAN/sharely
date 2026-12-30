import { type Locale, translate } from "@sharely/i18n";
import { ToastProvider } from "@sharely/ui";
import addonA11y from "@storybook/addon-a11y";
import addonDocs from "@storybook/addon-docs";
import { definePreview } from "@storybook/react-vite";
import "./preview.css";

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
    (Story, { globals }) => {
      const locale = toLocale(globals.locale);
      // On the root element because dialogs and toasts are rendered outside the story.
      document.documentElement.dataset.theme = globals.theme;
      document.documentElement.lang = locale;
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
