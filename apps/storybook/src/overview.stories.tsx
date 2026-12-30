import { Button, Card, DotBackground, Input, LogoMark, useToast } from "@sharely/ui";
import { Monitor, Plus, Search, Send } from "lucide-react";
import { useEffect } from "react";
import preview from "../.storybook/preview.tsx";
import { sampleText } from "./sample-text.ts";

const meta = preview.meta({ title: "Overview" });

type Text = ReturnType<typeof sampleText>;

/** Not a product screen: the first components side by side, to judge the overall direction. */
function Specimen({ text }: { text: Text }) {
  const showToast = useToast();
  useEffect(() => {
    showToast({ tone: "success", title: text.toastSent, duration: Number.POSITIVE_INFINITY });
    showToast({
      tone: "danger",
      title: text.toastFailed,
      description: text.toastFailedBody,
      action: { label: text.retry, hint: text.retryHint, onPress: () => undefined },
      duration: Number.POSITIVE_INFINITY,
    });
  }, [showToast, text]);

  return (
    <DotBackground className="min-h-screen px-4 py-10 md:px-10 md:py-14">
      <main className="mx-auto flex max-w-240 flex-col gap-8">
        <div className="flex items-center gap-3">
          <LogoMark className="size-12" />
          <h1 className="font-bold font-title text-display">Sharely</h1>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-2">
          <Card tone="brand">
            <h2 className="font-bold font-title text-title">{text.connectTitle}</h2>
            <p className="mt-2 max-w-72 text-body text-on-brand-card-muted">{text.connectBody}</p>
            <Button variant="primary" icon={<Plus />} className="mt-6">
              {text.addDevice}
            </Button>
          </Card>
          <div className="flex flex-col gap-3">
            <Card asChild interactive>
              <button type="button">
                <span className="flex items-center gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text">
                    <Monitor aria-hidden="true" className="size-5" />
                  </span>
                  <span>
                    <span className="block font-semibold text-body">{text.cardTitle}</span>
                    <span className="block text-label text-muted">{text.cardBody}</span>
                  </span>
                </span>
              </button>
            </Card>
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" icon={<Send />}>
                  {text.send}
                </Button>
                <Button>{text.details}</Button>
                <Button variant="ghost">{text.cancel}</Button>
                <Button variant="danger">{text.remove}</Button>
                <Button variant="primary" loading>
                  {text.sending}
                </Button>
                <Button disabled>{text.save}</Button>
              </div>
            </Card>
          </div>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-3">
          <Input
            type="search"
            label={text.search}
            placeholder={text.searchPlaceholder}
            icon={<Search />}
          />
          <Input
            label={text.deviceName}
            defaultValue={text.deviceNameValue}
            hint={text.deviceNameHint}
          />
          <Input
            label={text.deviceName}
            defaultValue={text.deviceNameValue}
            error={text.deviceNameError}
          />
        </div>
      </main>
    </DotBackground>
  );
}

export const Overview = meta.story({
  render: (_, { globals }) => <Specimen text={sampleText(globals)} />,
});
