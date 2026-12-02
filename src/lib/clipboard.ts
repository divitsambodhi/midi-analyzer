import { toast } from "./toast";

/**
 * The single clipboard-read path for the whole site, the mirror of `copyText`.
 *
 * For a "Paste" button: a control that fills the input from the clipboard
 * without the visitor having to focus the box first. Reading is far more
 * restricted than writing, so failure is the common case rather than the odd
 * one. Firefox has no `readText` for page scripts at all, Safari only allows
 * it behind its own paste confirmation, and every browser refuses when the
 * permission is denied or the document is not focused.
 *
 * That is why the failure toast names the keyboard instead of asking the
 * visitor to try again: Ctrl+V always works, and it is the only advice that
 * helps on a browser that will never grant the permission.
 *
 * Touches `navigator`, so only components may import it. Tool logic stays pure.
 *
 * @returns the clipboard text, or null when the browser blocked or does not
 * support reading. Never throws, so a panel can simply keep its current input
 * when null comes back.
 */
export async function readText(): Promise<string | null> {
  try {
    if (typeof navigator === "undefined" || typeof navigator.clipboard?.readText !== "function") {
      throw new Error("The clipboard API is unavailable.");
    }
    return await navigator.clipboard.readText();
  } catch {
    toast({
      title: "Paste failed",
      description:
        "Your browser blocked reading the clipboard. Click the input and press Ctrl+V (Cmd+V on a Mac) instead.",
      variant: "error",
    });
    return null;
  }
}

/** Keep the legacy selection alive until the synchronous copy command returns. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof window !== "undefined" && window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denial can still allow copying a focused selection.
  }
  if (typeof document === "undefined") return false;
  const previous = document.activeElement;
  const area = document.createElement("textarea");
  try {
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
    if (previous instanceof HTMLElement) previous.focus({preventScroll:true});
  }
}
