/** Accidental change detection only. Use SHA-256 when available in the host WebView. */
export async function fingerprint(
  text: string,
  scheme?: string,
  subtle: Pick<SubtleCrypto, "digest"> | undefined = typeof window === "undefined" ? undefined : window.crypto?.subtle,
): Promise<string> {
  if (subtle && !scheme?.startsWith("local:")) {
    const bytes = new TextEncoder().encode(text);
    const result = new Uint8Array(await subtle.digest("SHA-256", bytes));
    return "sha256:" + Array.from(result, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  // An older WebView may have no SubtleCrypto. Never compare different schemes as equal.
  let a = 0x811c9dc5,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = (Math.imul(b, 33) ^ code) >>> 0;
  }
  return `local:${text.length}:${a}:${b}`;
}

interface TransactionalFile<F> {
  read(file: F): Promise<string>;
  process(file: F, fn: (data: string) => string): Promise<string>;
}

/** The snapshot is checked again inside Vault.process to close the read/modify race. */
export async function replaceIfCurrent<F>(
  vault: TransactionalFile<F>,
  file: F,
  expected: string,
  replacement: string,
): Promise<boolean> {
  let applied = false;
  await vault.process(file, (current) => {
    if (current !== expected) return current;
    applied = true;
    return replacement;
  });
  return applied;
}
