const NOTES = {
  ink: "A · Ink — technical, dark-first. Hairline structure, inverted primary actions, mono metadata.",
  paper:
    "B · Paper — editorial, light-first. Serif display titles, warm paper surfaces, rules instead of cards.",
  studio:
    "C · Studio — calm, soft depth. Cool neutrals, generous radii, layered shadows, indigo accent.",
};

const DEFAULT_THEME = { ink: "dark", paper: "light", studio: "light" };
const TITLE_FALLBACK = { inbox: "Inbox", sessions: "Sessions", chat: "Session", overview: "Overview" };

const params = new URLSearchParams(location.search);
const body = document.body;

let dir = params.get("dir") ?? "ink";
let screen = params.get("screen") ?? "chat";
let theme = params.get("theme") ?? DEFAULT_THEME[dir] ?? "dark";
let themePinned = params.has("theme");

if (!NOTES[dir]) dir = "ink";
if (!TITLE_FALLBACK[screen]) screen = "chat";

function apply({ syncUrl = true } = {}) {
  body.dataset.dir = dir;
  body.dataset.theme = theme;
  body.dataset.screen = screen;

  const screenEl = document.querySelector(`.screen-${screen}`);
  document.getElementById("page-title").textContent =
    screenEl?.dataset.title ?? TITLE_FALLBACK[screen];
  document.getElementById("page-sub").textContent = screenEl?.dataset.sub ?? "";

  document.querySelectorAll('[data-set="dir"]').forEach((b) => {
    b.classList.toggle("on", b.dataset.value === dir);
  });
  document.querySelectorAll('[data-set="screen"]').forEach((b) => {
    b.classList.toggle("on", b.dataset.value === screen);
  });

  const note = document.getElementById("mock-note");
  if (note) note.textContent = NOTES[dir];

  const themeBtn = document.getElementById("mock-theme");
  if (themeBtn) themeBtn.textContent = theme === "dark" ? "Light" : "Dark";

  const icon = document.querySelector("#theme-btn use");
  if (icon) icon.setAttribute("href", theme === "dark" ? "#i-sun" : "#i-moon");
  document.getElementById("theme-btn")?.setAttribute(
    "aria-label",
    theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
  );

  if (syncUrl) {
    const next = new URLSearchParams();
    next.set("dir", dir);
    next.set("screen", screen);
    if (themePinned) next.set("theme", theme);
    history.replaceState(null, "", `?${next.toString()}`);
  }
}

document.querySelectorAll("[data-set]").forEach((button) => {
  button.addEventListener("click", () => {
    const value = button.dataset.value;
    if (button.dataset.set === "dir") {
      dir = value;
      if (!themePinned) theme = DEFAULT_THEME[dir] ?? "dark";
    } else {
      screen = value;
    }
    apply();
  });
});

document.getElementById("mock-theme")?.addEventListener("click", () => {
  theme = theme === "dark" ? "light" : "dark";
  themePinned = true;
  apply();
});

document.getElementById("theme-btn")?.addEventListener("click", () => {
  theme = theme === "dark" ? "light" : "dark";
  themePinned = true;
  apply();
});

if (params.get("clean") === "1") body.classList.add("capture");

apply({ syncUrl: false });
