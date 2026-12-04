import React from "react";
import { createRoot } from "react-dom/client";
import { AppRoot } from "@telegram-apps/telegram-ui";
import "@telegram-apps/telegram-ui/dist/styles.css";
import { App } from "./App";
import { ensureAuth, tg } from "./api";
import "./app.css";

const webApp = tg();
try {
  webApp?.ready?.();
  webApp?.expand?.();
  webApp?.BackButton?.hide?.();
} catch {
  // вне Telegram это не нужно
}

async function boot(): Promise<void> {
  const root = createRoot(document.getElementById("root") as HTMLElement);
  const ok = await ensureAuth();
  root.render(
    <React.StrictMode>
      <AppRoot>
        <App authed={ok} />
      </AppRoot>
    </React.StrictMode>,
  );
}

void boot();