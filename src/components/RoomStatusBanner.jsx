/**
 * Уніфікований банер статусу підключення для мультиплеєрних ігор.
 * Показується автоматично при втраті інтернету ("offline") або перепідключенні ("reconnecting").
 */
export default function RoomStatusBanner({ status, onRetry, style }) {
  if (!status || status === "connected") return null;

  const isOffline = status === "offline";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "10px 14px",
        borderRadius: "var(--radius-sm)",
        background: isOffline ? "rgba(239,68,68,0.14)" : "rgba(245,158,11,0.14)",
        border: `1px solid ${
          isOffline ? "rgba(239,68,68,0.35)" : "rgba(245,158,11,0.35)"
        }`,
        color: isOffline ? "#fca5a5" : "#fcd34d",
        fontSize: "0.85rem",
        fontWeight: 600,
        ...style,
      }}
    >
      <span>
        {isOffline
          ? "📡 Немає інтернету. Сесію збережено — чекаємо зв'язок..."
          : "🔄 Відновлення з'єднання з кімнатою..."}
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          style={{
            background: "var(--bg2)",
            color: "var(--text)",
            border: "1px solid var(--bg3)",
            borderRadius: 8,
            padding: "4px 10px",
            fontSize: "0.8rem",
            fontWeight: 600,
            cursor: "pointer",
            fontFamily: "inherit",
            flexShrink: 0,
          }}
        >
          Оновити
        </button>
      )}
    </div>
  );
}

