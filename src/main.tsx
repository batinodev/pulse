import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Gauge,
  Leaf,
  Zap,
  LayoutDashboard,
  Gamepad2,
  HardDrive,
  Cpu,
  Network,
  ScrollText,
  RotateCcw,
  Minus,
  Square,
  X,
  RefreshCw,
  Play,
  Plus,
  ArrowUpRight,
  ShieldCheck,
} from "lucide-react";
import type { Bridge, State } from "../electron/model";
import { dictionary, Key } from "./language";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";
declare global {
  interface Window {
    pulse: Bridge;
  }
}
const views: Key[] = [
  "overview",
  "presets",
  "memory",
  "system",
  "network",
  "logs",
];
const icons = [LayoutDashboard, Gamepad2, HardDrive, Cpu, Network, ScrollText];

function App() {
  const [state, set] = useState<State>();
  const [lang, language] = useState(
    localStorage.lang === "tr" ||
      (!localStorage.lang && navigator.language.startsWith("tr"))
      ? "tr"
      : "en",
  );
  const [view, go] = useState(0);
  const [checked, check] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [notice, show] = useState("");
  const [modal, ask] = useState<{
    action: Key;
    arg?: string;
    detail: string;
  }>();
  const t = (k: Key) => dictionary[k][lang === "tr" ? 1 : 0];
  const label = (id: string) => {
    const [key, extra] = id.split(" ");
    if (key === "TCPNoDelay" || key === "TcpAckFrequency") return key;
    return Object.hasOwn(dictionary, key)
      ? t(key as Key) + (extra ? " · " + extra : "")
      : id;
  };
  async function call(action: Key, arg?: unknown) {
    if (["min", "max", "close"].includes(action)) {
      await window.pulse.call(action);
      return;
    }
    wait(true);
    show("");
    try {
      const r = await window.pulse.call(action, arg);
      if (r.details) set(r.details);
      if (!r.success) show(t("failed") + " · " + t(action) + " · " + r.error);
      else if (action === "master") {
        check(r.details.review?.map((x) => x.key) ?? []);
        if (!r.details.review?.length) show(t("noApps"));
      } else if (action === "closeApps") {
        const result = r.details.masterResult!;
        show(
          t("closedApps") +
            " · " +
            result.closed.length +
            "   " +
            t("stillOpen") +
            " · " +
            result.remaining.length +
            "   " +
            t("delta") +
            " · " +
            result.delta +
            " MiB",
        );
      } else if (action === "engine") {
        show(t("applied") + " · " + label(String(arg)));
      } else if (
        !["read", "select", "preset", "options", "arm", "pick"].includes(action)
      ) {
        const l = r.details.logs.at(-1);
        show(
          action === "apply"
            ? t("applied")
            : action === "health"
              ? t("checked")
              : action === "undo"
                ? t("undo")
                : ["clean", "purge", "trim", "discover", "standby"].includes(
                      action,
                    ) && l
                  ? label(l.key) + " · " + l.detail
                  : t("done") + " · " + t(action),
        );
      }
    } catch (e) {
      show(t("failed") + " · " + String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    window.pulse.listen(set);
    void call("read");
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.lang = lang;
    show("");
  }, [lang]);
  if (!state) return <main>{notice || t("read")}</main>;
  const s = state,
    h = s.hardware,
    m = s.samples.at(-1),
    p = s.library.find((x) => x.id === s.active),
    a = s.plan,
    o = s.options;
  const locked = !!s.running,
    win = s.platform === "Windows";
  const title = (id: string) =>
    ["world", "gta6"].includes(id)
      ? label(id)
      : s.library.find((x) => x.id === id)?.title || t("manual");
  const installed = s.installed.includes(
    s.selected.replace(/[\\/][^\\/]+$/, ""),
  );
  const issue =
    !h || !h.cores || !h.disks.length || s.rows.some((r) => !r.available);
  const button = (
    action: Key,
    disabled = false,
    detail = "",
    arg?: string,
    caption = t(action),
  ) => (
    <button
      disabled={busy || disabled}
      onClick={() =>
        detail ? ask({ action, arg, detail }) : call(action, arg)
      }
    >
      {caption}
    </button>
  );
  const toggle = (key: Key, on: boolean, fn: () => void, disabled = false) => (
    <button
      className="toggle"
      role="switch"
      aria-checked={on}
      disabled={busy || disabled}
      onClick={fn}
    >
      {t(key)}
      <i />
    </button>
  );
  const line = (k: Key, v?: string | number) => (
    <div className="line" key={k}>
      <span>{t(k)}</span>
      <strong>{v || t("na")}</strong>
    </div>
  );
  const modeList = ["performance", "normal", "saver"] as const;
  const current = s.engine;
  const review = s.review ?? [];
  const selection = review.filter((x) => checked.includes(x.key));
  const limits = (i: number) =>
    current?.min.length && current.max.length
      ? current.min[i] + "–" + current.max[i] + "%"
      : "—";
  const enginePanel = win && (
    <>
      <div className="engineGrid">
        <section>
          <header>
            <h2>{t("engine")}</h2>
            {current?.saved && button("restoreEngine", locked)}
          </header>
          <div className="modes">
            {modeList.map((mode, i) => {
              const Icon = [Zap, Gauge, Leaf][i];
              const active = current?.mode === mode;
              return (
                <button
                  key={mode}
                  aria-pressed={active}
                  disabled={
                    busy || locked || !current?.available.includes(mode)
                  }
                  title={t((mode + "Text") as Key)}
                  onClick={() =>
                    ask({
                      action: "engine",
                      arg: mode,
                      detail: t(mode) + " · " + t((mode + "Text") as Key),
                    })
                  }
                >
                  <Icon />
                  {t(mode)}
                  {active && <i className="dot" />}
                </button>
              );
            })}
          </div>
          {current ? (
            <div className="limits">
              <span>{current.mode ? t("cpuPolicy") : t("customPlan")}</span>
              <code>
                {t("ac")} {limits(0)}
              </code>
              <code>
                {t("dc")} {limits(1)}
              </code>
            </div>
          ) : (
            <p>{t("na")}</p>
          )}
        </section>
        <section className="masterPanel">
          <h2>
            <Activity /> Pulse Master
          </h2>
          <p>{t(h?.admin ? "standardOnly" : "masterText")}</p>
          {button(
            "master",
            locked || !h || h.admin,
            "",
            undefined,
            t("reviewApps"),
          )}
        </section>
      </div>
      {review.length > 0 && (
        <section className="review">
          <header>
            <h2>
              Pulse Master · {selection.length} / {review.length}
            </h2>
            <label>
              <input
                type="checkbox"
                checked={selection.length === review.length}
                onChange={(e) =>
                  check(e.target.checked ? review.map((x) => x.key) : [])
                }
              />
              {t("allApps")}
            </label>
          </header>
          <div className="appList">
            {review.map((x) => (
              <label key={x.key}>
                <input
                  type="checkbox"
                  checked={checked.includes(x.key)}
                  onChange={(e) =>
                    check(
                      e.target.checked
                        ? [...checked, x.key]
                        : checked.filter((k) => k !== x.key),
                    )
                  }
                />
                <b>{x.name}</b>
                <small>PID {x.id}</small>
                <code>{x.memory} MiB</code>
              </label>
            ))}
          </div>
          <header>
            <small>{t("closeHint")}</small>
            <button
              disabled={busy || locked || !selection.length}
              className="primary"
              onClick={() =>
                ask({
                  action: "closeApps",
                  detail:
                    selection.map((x) => x.name).join(", ") +
                    " · " +
                    t("closeHint"),
                })
              }
            >
              {t("closeApps")}
            </button>
          </header>
        </section>
      )}
      {s.masterResult && (
        <section>
          <header>
            <h2>Pulse Master</h2>
            <code>
              {t("delta")} {s.masterResult.delta} MiB
            </code>
          </header>
          {line("closedApps", s.masterResult.closed.join(", ") || "0")}
          {line("stillOpen", s.masterResult.remaining.join(", ") || "0")}
        </section>
      )}
    </>
  );
  const game = (
    <section>
      <header>
        <h2>{t("session")}</h2>
        {locked ? (
          <code>
            PID {s.running} {m?.frame?.toFixed(1)} {m?.frame ? "ms" : ""}
          </code>
        ) : (
          <button onClick={() => call("discover")} disabled={busy}>
            {t("discover")}
          </button>
        )}
      </header>
      <div className="flex">
        <select
          aria-label={t("select")}
          disabled={busy || locked}
          value={s.selected}
          onChange={(e) => call("select", e.target.value)}
        >
          <option value="" disabled>
            {t("select")}
          </option>
          {s.games.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <button disabled={busy || locked} onClick={() => call("pick")}>
          <Plus />
          {t("pick")}
        </button>
        <button
          className="primary"
          disabled={busy || locked || !s.selected || h?.admin || !h}
          onClick={() =>
            ask({
              action: "launch",
              detail:
                s.selected + " · " + (s.armed ? title(s.active) : t("off")),
            })
          }
        >
          <Play />
          {locked ? t("running") : t("launch")}
        </button>
      </div>
      {view === 0 && (
        <div className="line">
          <span>{s.selected ? title(s.active) : t("choose")}</span>
          <button className="link" onClick={() => go(1)}>
            {t("presets")}
            <ArrowUpRight />
          </button>
        </div>
      )}
    </section>
  );
  function logs(count: number) {
    return (
      <section>
        <header>
          <h2>{t("activity")}</h2>
          {count === 4 ? (
            <button className="link" onClick={() => go(5)}>
              {t("more")}
              <ArrowUpRight />
            </button>
          ) : (
            button("clear")
          )}
        </header>
        {!s.logs.length && <p>{t("empty")}</p>}
        {s.logs
          .slice(-count)
          .reverse()
          .map((l, i) => (
            <div className="entry" key={i}>
              <code>{l.time}</code>
              <b>
                {l.key === "health"
                  ? t("checked")
                  : l.key === "apply"
                    ? t("applied")
                    : label(l.key)}
              </b>
              <span>
                {l.key === "failed"
                  ? l.detail.replace(/^([a-z]+) · /, (_, k) => label(k) + " · ")
                  : l.key === "preset"
                    ? title(l.detail)
                    : l.key === "apply" || l.key === "undo"
                      ? label(l.detail)
                      : l.detail}
              </span>
            </div>
          ))}
      </section>
    );
  }
  function metric(k: Key, field: "cpu" | "gpu" | "ram", sub: string) {
    const data = s.samples
      .map((v) => ({
        x: 300 - (m!.time - v.time) / 200,
        y: field === "ram" ? (v.ram / v.total) * 100 : v[field],
      }))
      .filter((v) => v.y != null);
    const n = data.at(-1)?.y;
    return (
      <section>
        <header>
          <h2>{t(k)}</h2>
          <small>{field === "gpu" && m?.temp ? m.temp + " °C" : ""}</small>
        </header>
        <div className="number">
          {n != null ? n.toFixed(1) : "—"}
          <small> %</small>
        </div>
        <small>{sub}</small>
        <svg className="chart" viewBox="0 0 300 55" preserveAspectRatio="none">
          <path d="M0 54H300 M0 27H300" stroke="#272a30" />
          <polyline
            fill="none"
            stroke="#a6aeb9"
            strokeWidth="1.5"
            points={data.map((v) => v.x + "," + (54 - v.y! * 0.52)).join(" ")}
          />
        </svg>
      </section>
    );
  }
  function value(v: string) {
    if (v === "?") return t("na");
    if (v === "—") return t("unset");
    if (!v.startsWith("{")) return v;
    const data = JSON.parse(v);
    return data.auto
      ? t("autoPage")
      : data.pages
          .map(
            (x: { letter: string; initial: number; maximum: number }) =>
              x.letter + ": " + x.initial + " – " + x.maximum + " MiB",
          )
          .join(", ");
  }
  const rows = s.rows.filter((r) => r.group === view);
  const volume = (n?: number) => (n ? (n / 1024).toFixed(1) + " GiB" : "—");
  return (
    <>
      <aside>
        <div className="brand">
          <Activity />
          Pulse
        </div>
        <nav>
          {views.map((v, i) => {
            const Icon = icons[i];
            return (
              <button
                key={v}
                className={view === i ? "selected" : ""}
                onClick={() => go(i)}
              >
                <Icon />
                {t(v)}
              </button>
            );
          })}
        </nav>
        <footer>
          <button
            disabled={busy || locked}
            onClick={() => ask({ action: "revert", detail: t("backup") })}
          >
            <RotateCcw />
            {t("revert")}
          </button>
          <small>
            Pulse {s.version} · {s.platform}
          </small>
        </footer>
      </aside>
      <div className="bar">
        <small>
          <i className={m ? "dot" : ""} />
          {m ? t("live") : t("read")}
        </small>
        <div className="langs">
          {["tr", "en"].map((l) => (
            <button
              key={l}
              className={l === lang ? "on" : ""}
              onClick={() => language(l)}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        {[Minus, Square, X].map((Icon, i) => {
          const k = (["min", "max", "close"] as const)[i];
          return (
            <button key={k} aria-label={t(k)} onClick={() => call(k)}>
              <Icon />
            </button>
          );
        })}
      </div>
      <main key={view}>
        <header>
          <h1>{t(views[view])}</h1>
          <button disabled={busy} onClick={() => call("health")}>
            <RefreshCw />
            {t("health")}
          </button>
        </header>
        {h && (
          <div className="banner">
            <ShieldCheck />
            {h.admin ? t("elevated") : win ? t("limited") : t("root")}
            {win && !h.admin && button("admin", locked)}
          </div>
        )}
        {(notice || busy) && (
          <div className="toast" role="status">
            {busy ? t("pending") : notice}
            {!busy && (
              <button aria-label={t("close")} onClick={() => show("")}>
                <X />
              </button>
            )}
          </div>
        )}
        {view === 0 && (
          <>
            {enginePanel}
            <header>
              <h2>{t("history")}</h2>
              <small>
                {s.health ? (issue ? t("partial") : t("checked")) : t("read")}
              </small>
            </header>
            <div className="metrics">
              {metric("cpu", "cpu", h?.cpu || t("na"))}
              {metric("gpuName", "gpu", m?.model || h?.gpu || t("na"))}
              {metric("ram", "ram", volume(m?.ram) + " / " + volume(m?.total))}
            </div>
            {game}
            <div className="split">
              <section>
                <h2>{t("machine")}</h2>
                {line(
                  "cpu",
                  h &&
                    h.arch +
                      " · " +
                      (h.cores || "—") +
                      " " +
                      t("cores") +
                      " · " +
                      h.threads +
                      " " +
                      t("threads"),
                )}
                {line(
                  "gpuName",
                  (h?.gpu || m?.model || "—") +
                    " · " +
                    volume(m?.size || h?.vram),
                )}
                {line("os", h?.os)}
                {line(
                  "disks",
                  h?.disks.map((d) => d.name + " · " + d.type).join(", "),
                )}
                {line("adapters", h?.networks.join(", "))}
              </section>
              {logs(4)}
            </div>
          </>
        )}
        {view === 1 && (
          <>
            {game}
            <div className="profiles">
              <section>
                <h2>{t("preset")}</h2>
                {["", ...s.library.map((x) => x.id)].map((id) => (
                  <button
                    className={s.active === id ? "selected" : ""}
                    disabled={busy || locked}
                    key={id}
                    onClick={() => call("preset", id)}
                  >
                    {title(id)}
                  </button>
                ))}
              </section>
              <div>
                <section>
                  <header>
                    <h2>{title(s.active)}</h2>
                    {toggle("arm", s.armed, () => call("arm"), locked)}
                  </header>
                  {p && a ? (
                    <>
                      <p>{lang === "tr" ? p.tr : p.en}</p>
                      {line("budget", a.pool ? a.pool + " MiB" : "—")}
                      {line("workers", a.workers)}
                      {line("page", a.initial + " – " + a.maximum + " MiB")}
                      {a.flags.length > 0 && line("flags", a.flags.join(" "))}
                      {p.engine === "native" && <p>{t("native")}</p>}
                      <pre>{a.dxvk}</pre>
                      <p>{t("compat")}</p>
                      {button(
                        installed ? "remove" : "install",
                        !s.selected || locked || h?.admin,
                        s.selected + " · " + t("compat"),
                      )}
                    </>
                  ) : (
                    <>
                      {(["fg", "strip", "pool"] as const).map((k) =>
                        toggle(
                          k,
                          o[k],
                          () => call("options", { ...o, [k]: !o[k] }),
                          locked,
                        ),
                      )}
                      {o.fg && (
                        <div className="flex">
                          {[30, 45, 60, 90, 120, 144].map((cap) => (
                            <button
                              key={cap}
                              disabled={locked || busy}
                              className={o.cap === cap ? "selected" : ""}
                              onClick={() => call("options", { ...o, cap })}
                            >
                              {cap}
                            </button>
                          ))}{" "}
                          FPS
                        </div>
                      )}
                    </>
                  )}
                </section>
                <section>
                  <h2>{t("options")}</h2>
                  {!win &&
                    toggle(
                      "basalt",
                      o.basalt,
                      () => call("options", { ...o, basalt: !o.basalt }),
                      locked || !s.armed,
                    )}
                  {(["zero", "priority", "power"] as const).map((k) =>
                    toggle(
                      k,
                      o[k],
                      () => call("options", { ...o, [k]: !o[k] }),
                      locked || !s.armed || (k !== "zero" && !o.zero),
                    ),
                  )}
                </section>
              </div>
            </div>
          </>
        )}
        {view === 2 && (
          <section>
            <h2>{t("disks")}</h2>
            {h?.disks.map((d, i) => (
              <div className="line" key={i}>
                {d.name}
                <code>
                  {d.type}{" "}
                  {d.volumes
                    .map((v) => v.letter + ": " + volume(v.free))
                    .join(" ")}
                </code>
              </div>
            ))}
            {win && !rows.some((r) => r.id === "page") && <p>{t("noDrive")}</p>}
            {a && line("page", a.initial + " – " + a.maximum + " MiB")}
          </section>
        )}
        {view === 4 && (
          <section>{line("adapters", h?.networks.join(", "))}</section>
        )}
        {view >= 2 && view <= 4 && (
          <section>
            <div className="row">
              <span>{t("settings")}</span>
              <span>{t("current")}</span>
              <span>{t("target")}</span>
            </div>
            {!rows.length && <p>{t("unavailable")}</p>}
            {rows.map((r) => (
              <div className="row" key={r.id}>
                <div>
                  {label(r.id)}
                  {r.id.startsWith("TCP") || r.id.startsWith("Tcp") ? (
                    <small>{r.id.split(" ")[1]}</small>
                  ) : null}
                </div>
                <code>{value(r.current)}</code>
                <code>{value(r.target)}</code>
                {button(
                  r.saved ? "undo" : "apply",
                  locked ||
                    !s.health ||
                    !r.available ||
                    (r.admin && !h?.admin) ||
                    (!r.saved && r.current === r.target),
                  label(r.id) +
                    " · " +
                    (r.id === "page" && !r.saved
                      ? t("pageWarn")
                      : t("warning")),
                  r.id,
                  r.saved ? t("restore") : t("apply"),
                )}
              </div>
            ))}
          </section>
        )}
        {view === 2 && (
          <section>
            <h2>{t("once")}</h2>
            <p>{t("irreversible")}</p>
            <div className="flex">
              {button(
                "clean",
                locked || (!win && !h?.admin),
                t("irreversible"),
                undefined,
                t(win ? "clean" : "drop"),
              )}
              {win && button("standby", locked || !h?.admin, t("irreversible"))}
              {button("purge", locked || !h || h.admin, t("irreversible"))}
              {button(
                "trim",
                locked ||
                  !h?.admin ||
                  (win &&
                    !h.disks.some(
                      (d) => d.type.endsWith(" SSD") && d.volumes.length,
                    )),
                t("irreversible"),
              )}
            </div>
          </section>
        )}
        {view === 3 && win && (
          <section>
            <header>
              <h2>{t("timer")}</h2>
              <code>{s.timer ? s.timer + " ms" : t("off")}</code>
              <div className="flex">
                {[0, 0.5, 1].map((n) => (
                  <button
                    key={n}
                    disabled={busy || s.timer === n}
                    onClick={() => call("timer", n)}
                  >
                    {n ? n + " ms" : t("off")}
                  </button>
                ))}
              </div>
            </header>
          </section>
        )}
        {view === 3 && (
          <section>
            <header>
              <h2>{t("background")}</h2>
              <div className="flex">
                {button("release")}
                {button("scan")}
              </div>
            </header>
            <p>{t("safeList")}</p>
            {s.processes.map((x) => {
              const safe = s.safe.includes(x.name),
                held = s.frozen.includes(x.key);
              return (
                <div className="line" key={x.key}>
                  <code>
                    {x.name} · {x.id}
                  </code>
                  <div className="flex">
                    {toggle("safe", safe, () => call("safe", x.key), locked)}
                    {toggle(
                      "auto",
                      s.auto.includes(x.key),
                      () => call("auto", x.key),
                      locked || safe,
                    )}
                    {win &&
                      !held &&
                      button(
                        "isolate",
                        safe || x.id === s.running || !h || h.threads < 3,
                        x.name + " · " + t("isolate"),
                        x.key,
                      )}
                    {button(
                      held ? "resume" : "freeze",
                      safe || x.id === s.running,
                      held ? "" : x.name + " · " + t("risk"),
                      x.key,
                      held ? t("restore") : t("freeze"),
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}
        {view === 5 && logs(400)}
      </main>
      {modal && (
        <div className="overlay">
          <section role="dialog">
            <h2>{t(modal.action)}</h2>
            <p>{modal.detail}</p>
            <div className="flex">
              <button autoFocus onClick={() => ask(undefined)}>
                {t("cancel")}
              </button>
              <button
                className="primary"
                onClick={() => {
                  ask(undefined);
                  void call(
                    modal.action,
                    modal.action === "closeApps"
                      ? selection.map((p) => p.key)
                      : modal.arg,
                  );
                }}
              >
                {t("confirm")}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
