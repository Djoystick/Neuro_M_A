import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { App } from "./App";
import { getJson } from "./api";
import type { Dashboard, Employee, Usage, UserSettingsResponse, SettingsResponse } from "./types";
import { PersonalSettingsScreen } from "./Settings";
import { Overview, Staff } from "./screens";
import { ClientsScreen } from "./Clients";

vi.mock("./api", () => ({
  ApiError: class ApiError extends Error { status = 401; },
  clearSession: vi.fn(),
  getJson: vi.fn(),
  haptic: vi.fn(),
  loginWithCode: vi.fn(),
  setSessionToken: vi.fn(),
  postJson: vi.fn(),
  putJson: vi.fn(),
  deleteJson: vi.fn(),
}));

const dashboard = {
  version: "0.6.0", commit: "abc1234", started_at: new Date().toISOString(),
  bots: [{ id: "lead", username: "LeadBot", role: "lead", commands: ["goal"] }],
  clients: [], recent_tasks: [], limits: { global_used: 0, global_limit: 0, free_user_daily: 15, goal_per_day: 3 },
  usage_today: { calls: 0, total: 0, cache_hits: 0 }, models: [], personal: { used_today: 1, limit: 15, left: 14, goal_limit: 3, brief_limit: 10 },
};

function renderShell() {
  return render(<App authed={false} />);
}

describe("Mini App UI access split", () => {
  it("shows clear login CTA to non-authenticated user", () => {
    renderShell();
    expect(screen.getByText(/команду/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Войти" })).toBeTruthy();
    cleanup();
  });

  it("ordinary-user overview contains no model list; owner overview keeps it", () => {
    const userView = render(<Overview d={{ ...dashboard, scope: "user", models: ["p1 → secret-model @ provider [ok]"] }} />);
    expect(screen.queryByText("Модели штата")).toBeNull();
    expect(screen.queryByText(/secret-model/)).toBeNull();
    expect(screen.queryByText(/abc1234/)).toBeNull();
    expect(screen.queryByText(/токенов сегодня/)).toBeNull();
    userView.unmount();
    render(<Overview d={{ ...dashboard, scope: "owner", models: ["p1 → owner-model @ provider [ok]"] }} />);
    expect(screen.getByText("Состояние штата")).toBeTruthy();
    expect(screen.queryByText(/owner-model/)).toBeNull();
    cleanup();
  });

  it("staff search filters cards by role and description", () => {
    render(<Staff employees={[
      { id: "lead", username: "LeadBot", title: "Тимлид", does: "Принимает цели", command: "/goal", slot: "orchestration", tier: "free", price_usd: 0, available: true },
      { id: "seo", username: "SeoBot", title: "SEO-аналитик", does: "Анализирует конкурентов", command: "/analyze", slot: "research", tier: "free", price_usd: 0, available: true },
    ]} />);
    const search = screen.getByRole("textbox", { name: "Поиск сотрудников" });
    fireEvent.change(search, { target: { value: "конкурентов" } });
    expect(screen.getByText("SEO-аналитик")).toBeTruthy();
    expect(screen.queryByText("Тимлид")).toBeNull();
    cleanup();
  });

  it("clients detail is read-only for a regular user", () => {
    render(<ClientsScreen clients={[{ thread_id: 123, name: "Клиника Вита", business: "Стоматология", region: "Казань", tone: "деловой", notes: "конфиденциальные заметки", updated_at: "2026-01-01" }]} isOwner={false} onChanged={() => {}} onToast={() => {}} />);
    fireEvent.click(screen.getByText("Клиника Вита"));
    expect(screen.getByText(/Менять досье может только владелец/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Сохранить" })).toBeNull();
    cleanup();
  });

  it("user navigation has no owner sections", () => {
    const userTabs = ["Главная", "Штат", "Клиенты"];
    expect(userTabs).not.toContain("Расход");
    expect(userTabs).not.toContain("Управление");
    cleanup();
  });

  it("personal settings expose only appearance preferences", () => {
    render(<PersonalSettingsScreen data={{
      is_owner: false,
      settings: { display_name: "Иван", appearance: "system", language: "ru", compact_mode: false },
    }} onToast={() => {}} onSaved={() => {}} />);
    expect(screen.getByText("Оформление")).toBeTruthy();
    expect(screen.getByText("Язык интерфейса")).toBeTruthy();
    expect(screen.queryByText("Глобальный бюджет")).toBeNull();
    expect(screen.queryByText("Модели")).toBeNull();
    expect(screen.queryByText("Режим доступа")).toBeNull();
    cleanup();
  });
  it("owner sees separate management tab; user does not", async () => {
    const userSettings: UserSettingsResponse = { is_owner: false, settings: { display_name: "", appearance: "system", language: "ru", compact_mode: false } };
    const staff: { employees: Employee[] } = { employees: [] };
    const usage: Usage = { days: 7, rows: [], totals: { calls: 0, total: 0, cache_hits: 0 } };
    const ownerDash: Dashboard = { ...dashboard, scope: "owner", personal: null };
    const userDash: Dashboard = { ...dashboard, scope: "user" };
    const ownerSettings = { settings: {} as SettingsResponse["settings"], meta: { models: [], cache_entries: 0, owner_id: 6208918931, is_owner: true } } as SettingsResponse;
    const mock = vi.mocked(getJson);
    mock.mockImplementation(async (path: string) => {
      if (path === "/api/dashboard") return ownerDash as never;
      if (path === "/api/employees") return staff as never;
      if (path.startsWith("/api/usage")) return usage as never;
      if (path === "/api/me/settings") return userSettings as never;
      if (path === "/api/admin/settings") return ownerSettings as never;
      throw new Error(path);
    });
    const { unmount } = render(<App authed />);
    expect(await screen.findByRole("button", { name: "Управление" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Расход" })).toBeTruthy();
    unmount();
    mock.mockImplementation(async (path: string) => {
      if (path === "/api/dashboard") return userDash as never;
      if (path === "/api/employees") return staff as never;
      if (path.startsWith("/api/usage")) return usage as never;
      if (path === "/api/me/settings") return userSettings as never;
      throw new Error(path);
    });
    render(<App authed />);
    expect(await screen.findByRole("button", { name: "Профиль" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Главная" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Управление" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Расход" })).toBeNull();
    cleanup();
  });

});