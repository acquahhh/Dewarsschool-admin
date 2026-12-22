export type Theme = "system" | "light" | "dark";

const KEY = "dewars-settings";

export function storedTheme(): Theme {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? "{}").theme;
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

let media: MediaQueryList | null = null;
const onSystemChange = () => applyTheme(storedTheme());

/** Switch the page between light and dark. "system" follows the device setting live. */
export function applyTheme(theme: Theme) {
  if (typeof window === "undefined") return;
  media ??= window.matchMedia("(prefers-color-scheme: dark)");
  media.removeEventListener("change", onSystemChange);
  if (theme === "system") media.addEventListener("change", onSystemChange);
  const dark = theme === "dark" || (theme === "system" && media.matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/** Runs before the page paints, so a dark theme doesn't flash white on load. */
export const themeBootScript = `try{var t=JSON.parse(localStorage.getItem("${KEY}")||"{}").theme;var d=t==="dark"||((t!=="light")&&matchMedia("(prefers-color-scheme: dark)").matches);if(d){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}}catch(e){}`;
