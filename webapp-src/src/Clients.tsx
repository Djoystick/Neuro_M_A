import { useState } from "react";
import type { ClientRow } from "./types";
import { deleteJson, haptic, putJson } from "./api";

interface Props {
  clients: ClientRow[];
  isOwner: boolean;
  onChanged: () => void;
  onToast: (text: string, bad?: boolean) => void;
}

export function ClientsScreen({ clients, isOwner, onChanged, onToast }: Props) {
  const [open, setOpen] = useState<ClientRow | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (c: ClientRow) => {
    setBusy(true);
    try {
      await putJson(`/api/clients/${c.thread_id}`, {
        name: c.name,
        business: c.business,
        region: c.region,
        tone: c.tone ?? "",
        notes: c.notes ?? "",
      });
      haptic("ok");
      onToast("Досье сохранено");
      setOpen(null);
      onChanged();
    } catch (e) {
      haptic("error");
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c: ClientRow) => {
    if (!confirm(`Удалить досье «${c.name}»? История темы останется, досье — нет.`)) return;
    setBusy(true);
    try {
      await deleteJson(`/api/clients/${c.thread_id}`);
      haptic("ok");
      onToast("Досье удалено");
      setOpen(null);
      onChanged();
    } catch (e) {
      haptic("error");
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="sec">Досье клиентов</h2>
      {clients.length ? (
        clients.map((c) => (
          <div
            className="row"
            key={c.thread_id}
            style={{ cursor: "pointer" }}
            onClick={() => {
              haptic("tap");
              setOpen({ ...c, tone: c.tone ?? "", notes: c.notes ?? "" });
            }}
          >
            <span>
              {c.name}
              <span style={{ display: "block", color: "var(--secondary)", fontSize: 12, marginTop: 2 }}>{c.business}</span>
            </span>
            <span className="v" style={{ color: "var(--secondary)", fontSize: 12 }}>
              тема {c.thread_id} ›
            </span>
          </div>
        ))
      ) : (
        <div className="empty">Досье пока нет. Создаётся командой /client в теме клиента.</div>
      )}

      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>{open.name}</h3>
            <div className="hint">Тема {open.thread_id}. Правки сразу попадают в контекст ботов.</div>

            <label className="field">
              <span>Клиент</span>
              <input value={open.name} disabled={!isOwner} onChange={(e) => setOpen({ ...open, name: e.target.value })} />
            </label>
            <label className="field">
              <span>Бизнес</span>
              <input value={open.business} disabled={!isOwner} onChange={(e) => setOpen({ ...open, business: e.target.value })} />
            </label>
            <label className="field">
              <span>Регион</span>
              <input value={open.region} disabled={!isOwner} onChange={(e) => setOpen({ ...open, region: e.target.value })} />
            </label>
            <label className="field">
              <span>Тон общения</span>
              <input value={open.tone ?? ""} disabled={!isOwner} onChange={(e) => setOpen({ ...open, tone: e.target.value })} />
            </label>
            <label className="field">
              <span>Заметки</span>
              <textarea value={open.notes ?? ""} disabled={!isOwner} onChange={(e) => setOpen({ ...open, notes: e.target.value })} />
            </label>

            {isOwner ? (
              <div className="btnrow">
                <button className="btn" disabled={busy} onClick={() => void save(open)}>
                  {busy ? "Сохраняю…" : "Сохранить"}
                </button>
                <button className="btn danger" disabled={busy} onClick={() => void remove(open)}>
                  Удалить
                </button>
                <button className="btn ghost" onClick={() => setOpen(null)}>
                  Отмена
                </button>
              </div>
            ) : (
              <div className="hint" style={{ marginTop: 12 }}>
                Менять досье может только владелец аккаунта.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}