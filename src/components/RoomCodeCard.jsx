import { useState, useRef, useEffect } from "react";

/**
 * Уніфікована клікабельна картка коду кімнати для лобі мультиплеєрних ігор.
 * При натисканні копіює код у буфер обміну та показує підтвердження.
 */
export default function RoomCodeCard({
  code,
  hint = "Код кімнати — натисни, щоб скопіювати",
  copiedText = "✓ Код скопійовано!",
  style,
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  if (!code) return null;

  function markCopied() {
    setCopied(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  }

  function handleCopy() {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(markCopied, () => {
        fallbackCopy(code);
      });
    } else {
      fallbackCopy(code);
    }
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (ok) markCopied();
    } catch {
      // Буфер обміну недоступний у середовищі
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      style={{
        width: "100%",
        padding: 18,
        borderRadius: "var(--radius)",
        background: "linear-gradient(135deg, rgba(124,106,247,0.12), var(--bg2))",
        border: "1px solid rgba(167,139,250,0.3)",
        textAlign: "center",
        cursor: "pointer",
        fontFamily: "inherit",
        WebkitUserSelect: "none",
        userSelect: "none",
        display: "block",
        ...style,
      }}
    >
      <span
        style={{
          display: "block",
          color: "var(--text2)",
          margin: "0 0 6px",
          fontSize: "0.85rem",
        }}
      >
        {hint}
      </span>
      <span
        style={{
          display: "block",
          color: "var(--accent2)",
          fontSize: "2.8rem",
          fontWeight: 900,
          margin: 0,
          letterSpacing: "0.25em",
          paddingLeft: "0.25em",
          lineHeight: 1.1,
        }}
      >
        {code}
      </span>
      {copied && (
        <span
          style={{
            display: "block",
            color: "#34d399",
            fontSize: "0.8rem",
            fontWeight: 700,
            margin: "6px 0 0",
          }}
        >
          {copiedText}
        </span>
      )}
    </button>
  );
}

