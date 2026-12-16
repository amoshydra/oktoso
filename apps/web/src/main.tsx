import "@fontsource-variable/inter/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import { createRoot } from "react-dom/client";
import "@amoshydra/oktoso-ui/tokens.css";
import "@amoshydra/oktoso-ui/base.css";
import "./styles.css";
import { App } from "./app/App";
import { MediaViewer } from "./app/MediaViewer";
import { PayloadReader } from "./app/PayloadReader";
import {
  bootstrapBrowserHistory,
  HistoryProvider,
} from "./app/history";
import { registerServiceWorker } from "./pwa";
import { DESIGN_KEY, isDesignTheme } from "./app/app-helpers";

const savedTheme = localStorage.getItem("oktoso-theme");
document.documentElement.dataset.theme = savedTheme === "light" ? "light" : "dark";
const savedDesign = localStorage.getItem(DESIGN_KEY);
document.documentElement.dataset.design = isDesignTheme(savedDesign) ? savedDesign : "oktoso";

bootstrapBrowserHistory();
registerServiceWorker();

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app root");
createRoot(root).render(
  <HistoryProvider>
    <App />
    <MediaViewer />
    <PayloadReader />
  </HistoryProvider>,
);
