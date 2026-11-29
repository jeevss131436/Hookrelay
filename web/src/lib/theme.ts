/**
 * Colour theme. Dark is the default; the operator can switch to light in the
 * top bar. The choice lives in a plain, non-sensitive cookie (not HttpOnly:
 * the toggle writes it) so the server renders the right theme with no flash.
 */
export type Theme = "dark" | "light";

export const THEME_COOKIE = "hr_theme";

export function parseTheme(value: string | undefined | null): Theme {
  return value === "light" ? "light" : "dark";
}

/** Attributes for <html>: shadcn's dark variant keys off the .dark class. */
export function themeAttributes(theme: Theme): { className: string; "data-theme": Theme } {
  return { className: theme === "dark" ? "dark" : "", "data-theme": theme };
}
