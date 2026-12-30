import { Button, Logo } from "@sharely/ui";
import { Download, House, Share, SquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import { useText } from "../locale.tsx";

function Page({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-100 flex-col gap-6 px-5 py-10">
      <Logo className="h-11 self-start" />
      <div>
        <h1 className="font-semibold text-title">{title}</h1>
        <p className="mt-2 text-body text-muted">{body}</p>
      </div>
      {children}
    </div>
  );
}

const installSteps = [
  { icon: <Share />, label: "install.share", hint: "install.shareHint" },
  { icon: <SquarePlus />, label: "install.add" },
  { icon: <House />, label: "install.open" },
] as const;

/** app.sharely.stream in Safari. Connecting waits: the installed app has its own storage. */
export function InstallGuide() {
  const text = useText();
  return (
    <Page title={text("install.title")} body={text("install.body")}>
      <ol className="flex flex-col gap-5">
        {installSteps.map(({ icon, label, ...step }) => (
          <li key={label} className="flex gap-4">
            <span
              aria-hidden="true"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text *:size-5"
            >
              {icon}
            </span>
            <span className="self-center">
              <span className="block text-body">{text(label)}</span>
              {"hint" in step && (
                <span className="block text-label text-muted">{text(step.hint)}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </Page>
  );
}

export interface GetAppProps {
  system: "android" | "desktop";
  onDownload: (build: "android" | "windows" | "mac") => void;
  onOpenApp: () => void;
}

/** app.sharely.stream on a device that has its own app. */
export function GetApp({ system, onDownload, onOpenApp }: GetAppProps) {
  const text = useText();
  if (system === "android") {
    return (
      <Page title={text("visit.androidTitle")} body={text("visit.androidBody")}>
        <Button
          variant="primary"
          size="lg"
          icon={<Download />}
          onClick={() => onDownload("android")}
        >
          {text("visit.androidAction")}
        </Button>
        <Button onClick={onOpenApp}>{text("visit.androidOpen")}</Button>
      </Page>
    );
  }
  return (
    <Page title={text("visit.desktopTitle")} body={text("visit.desktopBody")}>
      <Button variant="primary" size="lg" icon={<Download />} onClick={() => onDownload("windows")}>
        {text("visit.windows")}
      </Button>
      <Button size="lg" icon={<Download />} onClick={() => onDownload("mac")}>
        {text("visit.mac")}
      </Button>
    </Page>
  );
}
