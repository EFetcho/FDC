"use client";

import { useEffect, useState } from "react";
import { THEME_COOKIE, THEME_STORAGE_KEY, type ThemeChoice as Choice } from "../../lib/theme";

const CHOICES: Array<{ id: Choice; label: string }> = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

function resolved(choice: Choice): "light" | "dark" {
  if (choice === "dark") return "dark";
  if (choice === "light") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyChoice(choice: Choice) {
  const theme = resolved(choice);
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-theme-choice", choice);
  root.style.colorScheme = theme;
  localStorage.setItem(THEME_STORAGE_KEY, choice);
  document.cookie = `${THEME_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

function storedChoice(): Choice {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === "light" || stored === "dark" || stored === "system") return stored;
  const attr = document.documentElement.getAttribute("data-theme-choice");
  if (attr === "light" || attr === "dark" || attr === "system") return attr;
  return "system";
}

export default function ThemeChoice() {
  const [choice, setChoice] = useState<Choice>("system");

  useEffect(() => {
    const next = storedChoice();
    setChoice(next);
    applyChoice(next);
  }, []);

  useEffect(() => {
    if (choice !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyChoice("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [choice]);

  return (
    <div className="theme-choice" role="group" aria-label="Color theme">
      {CHOICES.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={choice === item.id}
          onClick={() => {
            setChoice(item.id);
            applyChoice(item.id);
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
