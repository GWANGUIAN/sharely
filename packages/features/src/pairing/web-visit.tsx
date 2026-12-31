import { Button, Card, Logo } from "@sharely/ui";
import {
  Compass,
  Copy,
  Download,
  Ellipsis,
  House,
  Share,
  SquarePlus,
  TextAlignStart,
} from "lucide-react";
import type { ReactNode } from "react";
import { useText } from "../locale.tsx";

function Page({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-100 flex-col gap-6 px-5 py-10">
      <Logo className="h-11 self-start" />
      <div>
        <h1 className="font-semibold text-title">{title}</h1>
        <p className="mt-2 text-body text-muted">{body}</p>
      </div>
      {children}
    </main>
  );
}

const add = { icon: <SquarePlus />, label: "install.add", hint: "install.addHint" } as const;
const open = { icon: <House />, label: "install.open", hint: "install.openHint" } as const;
const share = { icon: <Share />, label: "install.menuShare" } as const;
/** iOS 26 moved the share button of Safari behind three dots, and iOS 27 into the page menu. */
const installSteps = {
  "page-menu": [
    { icon: <TextAlignStart />, label: "install.pageMenu", hint: "install.pageMenuHint" },
    share,
    add,
    open,
  ],
  "more-button": [
    { icon: <Ellipsis />, label: "install.menu", hint: "install.menuHint" },
    { ...share, hint: "install.menuShareHint" },
    add,
    open,
  ],
  "share-button": [
    { icon: <Share />, label: "install.share", hint: "install.shareHint" },
    add,
    open,
  ],
} as const;

export interface InstallGuideProps {
  /** Where Safari has its share button. `not-safari` cannot install, or does it in its own way. */
  browser: keyof typeof installSteps | "not-safari";
  /** The person came by the QR code of another device. */
  isInvited: boolean;
  onCopyAddress: () => void;
}

/** app.sharely.stream in Safari. Connecting waits: the installed app has its own storage. */
export function InstallGuide({ browser, isInvited, onCopyAddress }: InstallGuideProps) {
  const text = useText();
  if (browser === "not-safari") {
    return (
      <Page title={text("install.safariTitle")} body={text("install.safariBody")}>
        <Button variant="primary" size="lg" icon={<Copy />} onClick={onCopyAddress}>
          {text("install.copyAddress")}
        </Button>
        <p className="flex gap-2 text-label text-muted">
          <Compass aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {text("install.safariHint")}
        </p>
      </Page>
    );
  }
  return (
    <Page title={text("install.title")} body={text("install.body")}>
      {isInvited && <Card className="text-body">{text("install.invited")}</Card>}
      <ol className="flex flex-col gap-5">
        {installSteps[browser].map(({ icon, label, ...step }) => (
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
  onDownload: (build: "windows" | "macos") => void;
}

/** app.sharely.stream on a computer. Android gets a page of its own from the server. */
export function GetApp({ onDownload }: GetAppProps) {
  const text = useText();
  return (
    <Page title={text("visit.desktopTitle")} body={text("visit.desktopBody")}>
      <Button variant="primary" size="lg" icon={<Download />} onClick={() => onDownload("windows")}>
        {text("visit.windows")}
      </Button>
      <Button size="lg" icon={<Download />} onClick={() => onDownload("macos")}>
        {text("visit.mac")}
      </Button>
      <p className="text-label text-muted">{text("visit.iphoneHint")}</p>
    </Page>
  );
}
