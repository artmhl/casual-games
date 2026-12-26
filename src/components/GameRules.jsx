import { useState } from "react";

/**
 * Універсальна мінімалістична плашка з правилами для першого екрану будь-якої гри.
 * У згорнутому стані не дублює опис та кількість гравців із registry.js.
 *
 * Використання:
 *   import GameRules from "../../components/GameRules";
 *   <GameRules sections={[{ icon: "🎯", title: "Суть гри", text: "...", items: ["..."] }]} />
 */
export default function GameRules({ title = "Правила гри", sections = [] }) {
  const [open, setOpen] = useState(false);

  if (!sections.length) return null;

  return (
    <div
      style={{
        background: "var(--bg2)",
        border: open
          ? "1px solid rgba(167, 139, 250, 0.45)"
          : "1px solid var(--bg3)",
        borderRadius: "var(--radius)",
        overflow: "hidden",
        transition: "border-color 0.2s",
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          width: "100%",
          minHeight: 48,
          padding: "10px 16px",
          background: open
            ? "linear-gradient(135deg, rgba(124, 106, 247, 0.12), transparent)"
            : "transparent",
          border: "none",
          color: "var(--text)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          cursor: "pointer",
          textAlign: "left",
          fontFamily: "inherit",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 700, fontSize: "0.95rem" }}>
          <span style={{ fontSize: "1.05rem", lineHeight: 1 }}>📖</span>
          <span>{title}</span>
        </span>
        <span
          style={{
            fontSize: "0.75rem",
            fontWeight: 700,
            color: "var(--accent2)",
            background: "var(--bg3)",
            padding: "4px 10px",
            borderRadius: 999,
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          {open ? "Сховати ▲" : "Читати ▼"}
        </span>
      </button>

      {open && (
        <div
          style={{
            borderTop: "1px solid var(--bg3)",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          {sections.map((sec) => (
            <div key={sec.title} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: "0.75rem",
                  fontWeight: 800,
                  letterSpacing: "0.07em",
                  textTransform: "uppercase",
                  color: "var(--accent2)",
                }}
              >
                {sec.icon && <span style={{ fontSize: "0.95rem" }}>{sec.icon}</span>}
                <span>{sec.title}</span>
              </div>

              {sec.text && (
                <p
                  style={{
                    margin: 0,
                    fontSize: "0.9rem",
                    lineHeight: 1.5,
                    color: "var(--text)",
                  }}
                >
                  {sec.text}
                </p>
              )}

              {Array.isArray(sec.items) && sec.items.length > 0 && (
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  {sec.items.map((item, idx) => (
                    <li
                      key={idx}
                      style={{
                        fontSize: "0.88rem",
                        lineHeight: 1.48,
                        color: "var(--text2)",
                      }}
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
