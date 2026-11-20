"use client";

import React, { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export const THEME_STORAGE_KEY = "dp-theme";

// Runs in <head> before first paint so a saved dark theme never flashes light.
// Without a saved choice it follows the operating system setting.
export const themeInitScript = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}})();`;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const isDark = () => document.documentElement.classList.contains("dark");

function useIsDark() {
  return useSyncExternalStore(subscribe, isDark, () => false);
}

function toggleTheme() {
  const dark = !isDark();
  document.documentElement.classList.toggle("dark", dark);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  } catch {
    // storage blocked (private mode): the choice lasts for this page only
  }
}

/** Icon-only switch, for the landing navbar. */
export function ThemeToggleIcon({ className }: { className?: string }) {
  const dark = useIsDark();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      className={cn(
        "border-border text-foreground hover:bg-accent flex size-8 items-center justify-center rounded-md border transition-colors",
        className,
      )}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

/** Full-width row with a label, for the bottom of the dashboard sidebar. */
export function ThemeToggleRow({ className }: { className?: string }) {
  const dark = useIsDark();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-pressed={dark}
      className={cn(
        "border-border bg-muted text-foreground hover:bg-accent flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-xs font-semibold transition-colors",
        className,
      )}
    >
      <span className="flex items-center gap-2">
        {dark ? <Moon className="size-4" /> : <Sun className="size-4" />}
        {dark ? "Dark mode" : "Light mode"}
      </span>
      <span
        className={cn(
          "relative h-4 w-7 rounded-full transition-colors",
          dark ? "bg-[#16a34a]" : "bg-border",
        )}
      >
        <span
          className={cn(
            "bg-card absolute top-0.5 size-3 rounded-full transition-all",
            dark ? "left-3.5" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}
