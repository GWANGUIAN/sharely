import { sourceOfFile } from "@sharely/features";
import type { FileSource } from "@sharely/platform";

/**
 * Must run in a press of a button. `whenReady` waits until the app may work again: the window for
 * choosing covers the page, which counts as going to the background.
 */
export async function pickFiles(whenReady: () => Promise<void>): Promise<readonly FileSource[]> {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.hidden = true;
  // Safari forgets an input that is not in the page.
  document.body.append(input);
  const chosen = await new Promise<readonly File[]>((resolve) => {
    input.addEventListener("change", () => resolve([...(input.files ?? [])]));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
  input.remove();
  await whenReady();
  return chosen.map(sourceOfFile);
}
