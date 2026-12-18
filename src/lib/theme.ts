import { useEffect } from "react";

// Parse a CSS color (hex or rgb[a]) into [r,g,b] 0-255, or null if unknown or fully
// transparent. A transparent body (the browser default) must not read as black, or a
// standalone page would get dark-mode badge colours over the light fallback tokens.
export function parseColor(value: string): [number, number, number] | null {
  const v = value.trim();
  if (!v || v === "transparent") return null;
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = v.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?/i);
  if (rgb) {
    if (rgb[4] !== undefined && Number(rgb[4]) === 0) return null;
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return null;
}

// Relative luminance (0 dark .. 1 light) of the effective page background.
function backgroundIsDark(): boolean {
  const root = document.documentElement;
  const fromVar = getComputedStyle(root).getPropertyValue("--background-color-default");
  const bg = parseColor(fromVar) ?? parseColor(getComputedStyle(document.body).backgroundColor) ?? [255, 255, 255];
  const [r, g, b] = bg.map((c) => c / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.5;
}

// Keep a `.dark` class on <html> in sync with the host canvas theme, so Catalyst
// components (class-based dark mode) follow the app's light/dark like the rest of
// the canvas does through the Primer variables.
export function useHostDarkMode(): void {
  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle("dark", backgroundIsDark());
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-color-mode", "data-theme"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", apply);
    };
  }, []);
}
