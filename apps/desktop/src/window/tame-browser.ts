/** Turns off what makes sense for a web page, but not for an app. */
export function tameBrowser(page: Document): void {
  // Our own menus stop the event before it gets here. In a text field the menu can paste.
  page.addEventListener("contextmenu", (event) => {
    if (!isTextField(event.target)) event.preventDefault();
  });
  page.addEventListener("keydown", (event) => {
    const isReload = event.code === "F5" || (event.ctrlKey && event.code === "KeyR");
    const isPageCommand = event.ctrlKey && ["KeyP", "KeyS", "KeyU", "KeyG"].includes(event.code);
    const isBack = event.altKey && ["ArrowLeft", "ArrowRight"].includes(event.code);
    if (isReload || isPageCommand || isBack) event.preventDefault();
  });
}

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
