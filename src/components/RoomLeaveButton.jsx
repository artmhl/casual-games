import { useState, useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * Уніфікована кнопка виходу / розпуску кімнати для мультиплеєрних ігор.
 * Вбудовується через портал у слот #game-header-action у шапці GamePage.
 */
export default function RoomLeaveButton({
  isHost = false,
  onLeave,
  hostLabel = "🗑 Розпустити",
  playerLabel = "🚪 Вийти",
  hostConfirm = "Ви дійсно хочете розпустити кімнату?",
  playerConfirm = "Ви дійсно хочете вийти з кімнати?",
  slotId = "game-header-action",
}) {
  const [slot, setSlot] = useState(() =>
    typeof document !== "undefined" ? document.getElementById(slotId) : null
  );

  useEffect(() => {
    setSlot(document.getElementById(slotId));
  }, [slotId]);

  if (!slot) return null;

  return createPortal(
    <button
      type="button"
      className="back-btn"
      onClick={() => {
        const msg = isHost ? hostConfirm : playerConfirm;
        if (!msg || window.confirm(msg)) {
          onLeave?.();
        }
      }}
      style={{ color: "#ef4444" }}
    >
      {isHost ? hostLabel : playerLabel}
    </button>,
    slot
  );
}

