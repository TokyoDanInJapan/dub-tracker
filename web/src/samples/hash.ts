// The sample id used by the library, songs and the render tool. Runs in Node and the browser.

/** A short, stable id for a file: the first 16 hex digits of the SHA-256 of its bytes. */
export async function hashBytes(bytes: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(d.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}
