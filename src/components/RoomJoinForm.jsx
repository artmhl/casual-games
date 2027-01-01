import { useState, useRef, useEffect, useId } from "react";

function pluralSymbols(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "символ";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "символи";
  return "символів";
}

/**
 * Уніфікована форма підключення для мультиплеєрних ігор (ім'я + створити + увійти за кодом).
 * Залишає іграм повну свободу для власного hero-блоку, <GameRules /> та додаткових секцій,
 * але стандартизує валідацію, пасивні стани кнопок і підказки.
 */
export default function RoomJoinForm({
  playerName,
  setPlayerName,
  onCreate,
  onJoin,
  error = "",
  onClearError,
  busy = false,
  codeLength = 4,
  codeAlphabet,
  createButtonStyle,
  namePlaceholder = "Як тебе звати?",
  maxNameLength = 18,
  createLabel = "🏠 Створити кімнату",
  joinLabel = "Увійти →",
}) {
  const [code, setCode] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [codeTouched, setCodeTouched] = useState(false);
  const [invalidCharHint, setInvalidCharHint] = useState("");
  const nameInputRef = useRef(null);
  const hintTimerRef = useRef(null);

  const nameId = useId();
  const codeId = useId();

  useEffect(() => {
    return () => clearTimeout(hintTimerRef.current);
  }, []);

  const allowDigits = codeAlphabet ? /[0-9]/.test(codeAlphabet) : true;
  const sanitizeRegex = allowDigits ? /[^A-Z0-9]/g : /[^A-Z]/g;

  const trimmedName = playerName.trim();
  const hasName = trimmedName.length > 0;
  const hasCode = code.length > 0;
  const isCodeComplete = code.length === codeLength;

  const canCreate = hasName && !busy;
  const canJoin = hasName && isCodeComplete && !busy;

  const showNameError = nameTouched && !hasName;
  const showCodeMissingName = !hasName && hasCode;
  const showCodeIncomplete = hasName && hasCode && !isCodeComplete;
  const showCodeError = codeTouched && hasCode && !isCodeComplete;

  function showInvalidCharWarning() {
    const msg = allowDigits
      ? "Код містить лише латинські літери (A–Z) та цифри"
      : "Код містить лише латинські літери (A–Z)";
    setInvalidCharHint(msg);
    clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setInvalidCharHint(""), 3000);
  }

  function handleNameChange(e) {
    setPlayerName(e.target.value);
    if (error) onClearError?.();
  }

  function handleCodeChange(e) {
    const upper = e.target.value.toUpperCase();
    const cleaned = upper.replace(sanitizeRegex, "").slice(0, codeLength);
    if (upper !== cleaned && upper.length <= codeLength) {
      showInvalidCharWarning();
    } else if (invalidCharHint && cleaned !== code) {
      setInvalidCharHint("");
    }
    setCode(cleaned);
    if (error) onClearError?.();
  }

  function handleCreateClick() {
    if (busy) return;
    if (!hasName) {
      setNameTouched(true);
      nameInputRef.current?.focus();
      return;
    }
    onCreate?.();
  }

  function handleJoinClick() {
    if (busy) return;
    if (!hasName) {
      setNameTouched(true);
      nameInputRef.current?.focus();
      return;
    }
    if (!isCodeComplete) {
      setCodeTouched(true);
      return;
    }
    onJoin?.(code);
  }

  const baseInputStyle = {
    padding: "12px 14px",
    borderRadius: "var(--radius-sm)",
    background: "var(--bg)",
    border: "1px solid var(--bg3)",
    color: "var(--text)",
    fontSize: 16,
    width: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    outline: "none",
    fontFamily: "inherit",
    minHeight: 48,
    transition: "border-color 0.15s",
  };

  let codeBorderColor = "var(--bg3)";
  if (showCodeError) codeBorderColor = "rgba(239,68,68,0.7)";
  else if (showCodeMissingName) codeBorderColor = "rgba(245,158,11,0.65)";
  else if (isCodeComplete && hasName) codeBorderColor = "rgba(167,139,250,0.65)";

  let codeHint = null;
  let codeHintColor = "var(--text2)";
  if (invalidCharHint) {
    codeHint = `⌨️ ${invalidCharHint}`;
    codeHintColor = "#fbbf24";
  } else if (showCodeMissingName) {
    codeHint = "⚠️ Спочатку введи своє ім'я вище";
    codeHintColor = "#fbbf24";
  } else if (showCodeError) {
    codeHint = `Код має містити ${codeLength} ${pluralSymbols(codeLength)} (введено ${code.length})`;
    codeHintColor = "#f87171";
  } else if (showCodeIncomplete) {
    codeHint = `Введено ${code.length} з ${codeLength} ${pluralSymbols(codeLength)}`;
    codeHintColor = "var(--text2)";
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Картка імені */}
      <div
        style={{
          background: "var(--bg2)",
          borderRadius: "var(--radius)",
          border: `1px solid ${showNameError ? "rgba(239,68,68,0.55)" : "var(--bg3)"}`,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          transition: "border-color 0.15s",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <label
            htmlFor={nameId}
            style={{
              fontSize: "0.75rem",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: showNameError ? "#f87171" : "var(--text2)",
            }}
          >
            Твоє ім'я
          </label>
          {!hasName && (
            <span style={{ fontSize: "0.72rem", color: showNameError ? "#f87171" : "var(--text2)" }}>
              Обов'язково
            </span>
          )}
        </div>
        <input
          ref={nameInputRef}
          id={nameId}
          name="playerName"
          placeholder={namePlaceholder}
          value={playerName}
          onChange={handleNameChange}
          onBlur={() => {
            if (!hasName) setNameTouched(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleCreateClick();
          }}
          maxLength={maxNameLength}
          autoComplete="off"
          style={{
            ...baseInputStyle,
            borderColor: showNameError ? "rgba(239,68,68,0.7)" : "var(--bg3)",
          }}
        />
        {!hasName && (
          <p
            style={{
              margin: 0,
              fontSize: "0.8rem",
              lineHeight: 1.35,
              color: showNameError ? "#f87171" : "var(--text2)",
            }}
          >
            Введи ім'я, щоб створити кімнату або приєднатися
          </p>
        )}
      </div>

      {/* Створити кімнату */}
      <button
        type="button"
        className="btn-primary"
        onClick={handleCreateClick}
        disabled={!canCreate}
        style={{
          minHeight: 52,
          ...(canCreate ? createButtonStyle : null),
        }}
      >
        {busy ? "⏳ Підключення..." : createLabel}
      </button>

      {/* Розділювач */}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
        <span style={{ color: "var(--text2)", fontSize: "0.85rem", whiteSpace: "nowrap" }}>
          або приєднайся за кодом
        </span>
        <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
      </div>

      {/* Вхід за кодом */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label
          htmlFor={codeId}
          style={{
            fontSize: "0.75rem",
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "var(--text2)",
            paddingLeft: 2,
          }}
        >
          Код кімнати ({codeLength} {pluralSymbols(codeLength)})
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id={codeId}
            name="roomCode"
            placeholder={"X".repeat(codeLength)}
            value={code}
            onChange={handleCodeChange}
            onBlur={() => {
              if (hasCode && !isCodeComplete) setCodeTouched(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleJoinClick();
            }}
            maxLength={codeLength}
            size={codeLength}
            inputMode="text"
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            style={{
              ...baseInputStyle,
              flex: 1,
              minWidth: 0,
              background: "var(--bg2)",
              borderColor: codeBorderColor,
              textAlign: "center",
              letterSpacing: "0.25em",
              paddingLeft: "0.25em",
              fontWeight: 800,
              textTransform: "uppercase",
              minHeight: 50,
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={handleJoinClick}
            disabled={!canJoin}
            style={{
              width: "auto",
              padding: "0 20px",
              whiteSpace: "nowrap",
              flexShrink: 0,
              minHeight: 50,
              ...(canJoin
                ? {
                    borderColor: "var(--accent)",
                    background: "rgba(124,106,247,0.16)",
                    color: "var(--text)",
                  }
                : null),
            }}
          >
            {joinLabel}
          </button>
        </div>

        {codeHint && (
          <p style={{ margin: 0, fontSize: "0.8rem", color: codeHintColor, paddingLeft: 2 }}>
            {codeHint}
          </p>
        )}
      </div>

      {/* Помилка сервера / платформи */}
      {error && (
        <div
          role="alert"
          style={{
            background: "rgba(239,68,68,0.1)",
            border: "1px solid rgba(239,68,68,0.35)",
            borderRadius: "var(--radius-sm)",
            padding: "12px 16px",
          }}
        >
          <p style={{ color: "#f87171", margin: 0, fontSize: "0.9rem", fontWeight: 600 }}>
            ⚠️ {error}
          </p>
        </div>
      )}
    </div>
  );
}

