/** Turns off what makes sense for a web page, but not for an app. */
export function tameBrowser(page: Document): void {
  // Our own menus stop the event before it gets here. In a text field the menu can paste.
  page.addEventListener("contextmenu", (event) => {
    if (!isTextField(event.target)) event.preventDefault();
  });
  page.addEventListener("keydown", (event) => {
    const isCommand = event.ctrlKey || event.metaKey;
    const isReload = event.code === "F5" || (isCommand && event.code === "KeyR");
    const isPageCommand = isCommand && ["KeyP", "KeyS", "KeyU", "KeyG"].includes(event.code);
    const isArrow = ["ArrowLeft", "ArrowRight"].includes(event.code);
    // In a text field of a Mac, these move by a word or a line.
    const isBack = isArrow && (event.altKey || event.metaKey) && !isTextField(event.target);
    if (isReload || isPageCommand || isBack) event.preventDefault();
  });
}

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
