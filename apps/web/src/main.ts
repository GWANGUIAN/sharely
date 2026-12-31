import { readSigns, visitorOf } from "./visitor.ts";

// The QR code of another device has a secret behind the "#". It is of no use here, because the
// installed app cannot see it, so it does not stay in the address bar or the history.
const isInvited = location.pathname === "/pair";
if (location.hash !== "") history.replaceState(null, "", location.pathname);

const root = document.getElementById("root");
if (!root) throw new Error("the page has no root");

const visitor = visitorOf(readSigns());
if (visitor.kind === "app") {
  const { startApp } = await import("./app.tsx");
  await startApp(root, visitor.device);
} else {
  const { showVisit } = await import("./visit.tsx");
  showVisit(root, { visitor, isInvited });
}
