const params = new URLSearchParams(location.search);
const screen = params.get("screen") ?? "chat";

document.body.dataset.screen = screen;

if (params.get("clean") === "1") {
  document.body.classList.add("capture");
}

document.querySelectorAll("[data-lab-screen]").forEach((el) => {
  const isOn = el.dataset.labScreen === screen;
  el.classList.toggle("on", isOn);
  if (isOn) el.setAttribute("aria-current", "page");
});
