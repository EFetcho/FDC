export const THEME_STORAGE_KEY = "fdc-theme";
export const THEME_COOKIE = "fdc_theme";

export type ThemeChoice = "light" | "dark" | "system";

/** Runs before paint so a saved theme does not flash the other way. */
export const themeBootScript = `(function(){try{var stored=localStorage.getItem("${THEME_STORAGE_KEY}");var choice=stored==="light"||stored==="dark"||stored==="system"?stored:null;if(!choice){var match=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);choice=match?match[1]:"system";}var dark=choice==="dark"||(choice!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var root=document.documentElement;root.setAttribute("data-theme",dark?"dark":"light");root.setAttribute("data-theme-choice",choice);root.style.colorScheme=dark?"dark":"light";}catch(e){}})();`;
