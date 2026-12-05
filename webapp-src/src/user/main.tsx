import React from "react";
import { createRoot } from "react-dom/client";
import { AppRoot } from "@telegram-apps/telegram-ui";
import "@telegram-apps/telegram-ui/dist/styles.css";
import { App } from "./App";
import { ensureAuth, tg } from "../shared/api";
import "./user.css";
import "./premium.css";

const webApp = tg();
try { webApp?.ready?.(); webApp?.expand?.(); webApp?.BackButton?.hide?.(); } catch {}

async function boot(): Promise<void> {
  const root = createRoot(document.getElementById("root") as HTMLElement);
  const ok = await ensureAuth();
  root.render(<React.StrictMode><AppRoot><App authed={ok} /></AppRoot></React.StrictMode>);
}
void boot();
