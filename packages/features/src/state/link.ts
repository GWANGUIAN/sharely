/** Returns the address when the whole text is one web address. */
export function linkIn(text: string): string | null {
  const address = text.trim();
  if (!/^https?:\/\/\S+$/i.test(address)) return null;
  return URL.canParse(address) ? address : null;
}

/** An address with a name or a password in it is not opened just to read a title. */
export function maySeeTitle(address: string): boolean {
  const { username, password } = new URL(address);
  return username === "" && password === "";
}
