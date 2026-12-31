import "@fontsource-variable/gabarito";
import "./style.css";
import { render } from "preact";
import { App } from "./App.tsx";
import { startLang } from "./i18n.ts";

await startLang();
render(<App />, document.getElementById("app")!);
try { sessionStorage.removeItem("retry"); } catch { /* navigation privée */ }
