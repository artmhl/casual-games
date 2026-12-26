import { useState, useEffect, useRef, useCallback } from "react";
import { useMultiplayerRoom } from "../../lib/useMultiplayerRoom";
import RoomStatusBanner from "../../components/RoomStatusBanner";
import RoomLeaveButton from "../../components/RoomLeaveButton";
import content from "./content.json";

const GAME_SLUG = "bunker";
const LOBBY_TTL_MS = 10 * 60 * 1000; // 10 хв на очікування в лобі

const CATASTROPHES = content.catastrophes;
const PROFESSIONS = content.professions;
const HEALTH = content.health;
const PHOBIAS = content.phobias;
const BACKPACK = content.backpack;

// ─── УТИЛІТИ ─────────────────────────────────────────────────────────────────

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pickUnique(arr, n) {
  return shuffle(arr).slice(0, n);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateRoles(players) {
  const professions = pickUnique(PROFESSIONS, players.length);
  const healths = pickUnique(HEALTH, players.length);
  const phobias = pickUnique(PHOBIAS, players.length);
  const backpacks = pickUnique(BACKPACK, players.length);

  return players.map((p, i) => ({
    name: p.name,
    profession: professions[i],
    health: healths[i],
    phobia: phobias[i],
    backpack: backpacks[i],
  }));
}

const inputStyle = {
  padding: 12,
  borderRadius: "var(--radius-sm)",
  background: "var(--bg2)",
  border: "1px solid var(--bg3)",
  color: "var(--text)",
  fontSize: 16,
  width: "100%",
  boxSizing: "border-box",
};

// ─── СИНХРОНІЗОВАНИЙ ТАЙМЕР ───────────────────────────────────────────────────

function Timer({ endsAt, totalSeconds, onEnd }) {
  const calcLeft = useCallback(() => {
    if (endsAt) {
      return Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    }
    return totalSeconds;
  }, [endsAt, totalSeconds]);

  const [left, setLeft] = useState(calcLeft);
  const endedRef = useRef(false);
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    endedRef.current = false;
    setLeft(calcLeft());

    const tick = () => {
      const remaining = endsAt
        ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000))
        : null;

      setLeft((prev) => {
        const next = remaining !== null ? remaining : Math.max(0, prev - 1);
        if (next <= 0 && !endedRef.current) {
          endedRef.current = true;
          onEndRef.current?.();
        }
        return next;
      });
    };

    const id = setInterval(tick, endsAt ? 500 : 1000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [endsAt, calcLeft]);

  const mins = String(Math.floor(left / 60)).padStart(2, "0");
  const secs = String(left % 60).padStart(2, "0");
  const pct = totalSeconds > 0 ? Math.min(100, (left / totalSeconds) * 100) : 0;
  const urgent = left <= 30;

  return (
    <div style={{ textAlign: "center", width: "100%" }}>
      <div
        style={{
          fontSize: "3.5rem",
          fontWeight: 800,
          fontVariantNumeric: "tabular-nums",
          color: urgent ? "#f87171" : "var(--accent2)",
          letterSpacing: "-0.02em",
          lineHeight: 1,
        }}
      >
        {mins}:{secs}
      </div>
      <div
        style={{
          marginTop: 12,
          height: 6,
          borderRadius: 999,
          background: "var(--bg3)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            borderRadius: 999,
            background: urgent
              ? "linear-gradient(90deg,#f87171,#ef4444)"
              : "linear-gradient(90deg,var(--accent),var(--accent2))",
            transition: "width 0.5s linear, background 0.5s",
          }}
        />
      </div>
    </div>
  );
}

// ─── ГОЛОВНА КОМПОНЕНТА ───────────────────────────────────────────────────────

export default function BunkerMultiplayer() {
  const [codeInput, setCodeInput] = useState("");
  const {
    roomCode,
    playerName,
    setPlayerName,
    gameState,
    isHost,
    error,
    connStatus,
    createRoom,
    joinRoom,
    leaveRoom,
    updateRoom,
    patchRoom,
    forceReconnect,
    resetLocalRoom,
  } = useMultiplayerRoom(GAME_SLUG, {
    minPlayers: 3,
    maxPlayers: 5,
    lobbyTtlMs: LOBBY_TTL_MS,
    createInitialState: () => ({
      catastrophe: null,
      roles: [],
      votes: {},
      readyPlayers: [],
      discussionTime: 5,
      discussionEndsAt: null,
    }),
    onPlayerLeave: (state, leavingName) => {
      const newVotes = { ...(state.votes || {}) };
      delete newVotes[leavingName];
      return {
        ...state,
        players: (state.players || []).filter((p) => p.name !== leavingName),
        readyPlayers: (state.readyPlayers || []).filter((p) => p !== leavingName),
        roles: (state.roles || []).filter((r) => r.name !== leavingName),
        votes: newVotes,
      };
    },
    messages: {
      roomNotFound: "Кімнату не знайдено",
      gameAlreadyStarted: "Гра вже почалася",
      nameTaken: () => "Гравець з таким ім'ям вже є",
      roomFull: (max) => `У кімнаті вже ${max} гравців (максимум)`,
      hostDissolved: "Ведучий покинув гру, кімнату закрито.",
      lobbyExpired: "Час очікування в лобі вийшов (10 хв). Кімнату видалено.",
      allPlayersLeft: "Всі гравці вийшли. Гра завершена.",
    },
  });

  // ─── ДІЇ ХОСТА ─────────────────────────────────────────────────────────────

  function handleStart() {
    if (!gameState || gameState.players.length < 3) return;
    const cat = pickRandom(CATASTROPHES);
    const roleList = generateRoles(gameState.players);
    updateRoom({
      ...gameState,
      phase: "catastrophe",
      catastrophe: cat,
      roles: roleList,
      votes: {},
      readyPlayers: [],
      discussionEndsAt: null,
    });
  }

  function nextPhase(newPhase) {
    if (!gameState) return;
    const patch = { ...gameState, phase: newPhase };
    if (newPhase === "discussion") {
      patch.discussionEndsAt = Date.now() + (gameState.discussionTime || 5) * 60 * 1000;
    }
    updateRoom(patch);
  }

  function handleRestart() {
    if (!gameState) return;
    updateRoom({
      ...gameState,
      phase: "lobby",
      catastrophe: null,
      roles: [],
      votes: {},
      readyPlayers: [],
      discussionEndsAt: null,
      lobbyExpiresAt: Date.now() + LOBBY_TTL_MS,
    });
  }

  // ─── ДІЇ ГРАВЦЯ ────────────────────────────────────────────────────────────

  function toggleReady() {
    if (!gameState) return;
    patchRoom((cur) => {
      const readyList = cur.readyPlayers || [];
      const isReady = readyList.includes(playerName);
      const newReady = isReady
        ? readyList.filter((p) => p !== playerName)
        : [...readyList, playerName];
      return { ...cur, readyPlayers: newReady };
    });
  }

  function handleVote(targetName) {
    if (!gameState) return;
    patchRoom(
      (cur) => ({
        ...cur,
        votes: { ...(cur.votes || {}), [playerName]: targetName },
      }),
      {
        verify: (latest) =>
          latest.phase !== "voting" || latest.votes?.[playerName] === targetName,
      }
    );
  }

  // ─── РЕНДЕР: ЕКРАН ВХОДУ ───────────────────────────────────────────────────

  if (!roomCode) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ textAlign: "center", paddingTop: 4 }}>
          <div style={{ fontSize: "3.2rem", marginBottom: 10 }}>🏚️</div>
          <h1 style={{ fontSize: "2.1rem", fontWeight: 900, margin: "0 0 6px", color: "var(--accent2)" }}>
            БУНКЕР ОНЛАЙН
          </h1>
          <p style={{ color: "var(--text2)", fontSize: "0.95rem", margin: 0 }}>
            3–5 гравців, гра на різних пристроях
          </p>
        </div>

        {/* Спільне поле імені — окремо від дій */}
        <div style={{ background: "var(--bg2)", padding: 18, borderRadius: "var(--radius)", border: "1px solid var(--bg3)", display: "flex", flexDirection: "column", gap: 8 }}>
          <label style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text2)" }}>
            Твоє ім'я
          </label>
          <input
            placeholder="Як тебе звати?"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            maxLength={18}
            autoComplete="off"
            style={inputStyle}
          />
        </div>

        {/* Варіант 1: Створити кімнату (Хост) */}
        <button
          className="btn-primary"
          onClick={() => createRoom()}
          disabled={!playerName.trim()}
        >
          🏠 Створити кімнату
        </button>

        {/* Розділювач */}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
          <span style={{ color: "var(--text2)", fontSize: "0.85rem" }}>або приєднайся за кодом</span>
          <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
        </div>

        {/* Варіант 2: Увійти в існуючу кімнату (Гравець) */}
        <div style={{ display: "flex", gap: 8 }}>
          <input
            placeholder="XXXX"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && joinRoom(playerName, codeInput)}
            maxLength={4}
            size={4}
            autoComplete="off"
            style={{
              ...inputStyle,
              flex: 1,
              minWidth: 0,
              textAlign: "center",
              letterSpacing: "0.25em",
              fontWeight: 700,
              textTransform: "uppercase",
            }}
          />
          <button
            className="btn-secondary"
            onClick={() => joinRoom(playerName, codeInput)}
            disabled={!playerName.trim() || codeInput.trim().length < 4}
            style={{ width: "auto", padding: "0 20px", whiteSpace: "nowrap", flexShrink: 0 }}
          >
            Увійти →
          </button>
        </div>

        {error && (
          <div style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: "var(--radius-sm)", padding: "12px 16px" }}>
            <p style={{ color: "#f87171", margin: 0, fontSize: "0.9rem", fontWeight: 600 }}>⚠️ {error}</p>
          </div>
        )}
      </div>
    );
  }

  // ─── РЕНДЕР: ВІДНОВЛЕННЯ / ЗАВАНТАЖЕННЯ КІМНАТИ ───────────────────────────

  if (!gameState) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16, textAlign: "center", padding: "36px 0" }}>
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />
        <div style={{ fontSize: "2.5rem" }}>⏳</div>
        <p style={{ margin: 0, fontWeight: 700, fontSize: "1.05rem" }}>
          Відновлення сесії...
        </p>
        <p style={{ margin: 0, color: "var(--text2)", fontSize: "0.9rem" }}>
          Кімната {roomCode} · {playerName}
        </p>
        <button
          className="btn-secondary"
          onClick={() => resetLocalRoom()}
          style={{ marginTop: 8 }}
        >
          Вийти на екран підключення
        </button>
      </div>
    );
  }

  const currentPhase = gameState.phase;

  // ─── ФАЗА: ЛОБІ ─────────────────────────────────────────────────────────────
  if (currentPhase === "lobby") {
    const canStart = gameState.players.length >= 3 && gameState.players.length <= 5;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ background: "var(--bg2)", borderRadius: "var(--radius)", padding: 20, textAlign: "center" }}>
          <p style={{ color: "var(--text2)", margin: "0 0 4px", fontSize: 14 }}>Код кімнати — повідом іншим</p>
          <p style={{ color: "var(--accent2)", fontSize: 44, fontWeight: 700, margin: 0, letterSpacing: 8 }}>
            {roomCode}
          </p>
        </div>

        <div style={{ background: "var(--bg2)", borderRadius: "var(--radius)", overflow: "hidden" }}>
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--bg3)", display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontWeight: 700 }}>Гравці</span>
            <span style={{ color: "var(--text2)" }}>{gameState.players.length}/5</span>
          </div>
          {gameState.players.map((p, i) => (
            <div key={p.name} style={{ padding: "12px 16px", borderBottom: i < gameState.players.length - 1 ? "1px solid var(--bg3)" : "none", display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.8rem", fontWeight: 700 }}>
                {i + 1}
              </span>
              <span style={{ fontWeight: 600 }}>{p.name} {p.name === gameState.host && "(Хост)"}</span>
            </div>
          ))}
        </div>

        {isHost && (
          <div style={{ background: "var(--bg2)", padding: "16px", borderRadius: "var(--radius)", textAlign: "center" }}>
            <p style={{ color: "var(--text2)", marginBottom: 8, fontSize: "0.9rem" }}>
              Час на обговорення (хв)
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
              {[5, 7, 10].map((t) => {
                const isActive = (gameState.discussionTime || 5) === t;
                return (
                  <button
                    key={t}
                    onClick={() => updateRoom({ ...gameState, discussionTime: t })}
                    style={{
                      flex: 1,
                      padding: "8px",
                      borderRadius: "var(--radius-sm)",
                      background: isActive ? "var(--accent)" : "var(--bg3)",
                      border: "none",
                      color: "#fff",
                      fontWeight: 600,
                      cursor: "pointer",
                      transition: "0.2s",
                      fontFamily: "inherit",
                    }}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 8 }}>
          {isHost ? (
            <button className="btn-primary" onClick={handleStart} disabled={!canStart}>
              {canStart ? "Почати гру" : "Очікування гравців (мін 3)..."}
            </button>
          ) : (
            <p style={{ color: "var(--text2)", textAlign: "center", margin: "8px 0" }}>Очікуємо хоста...</p>
          )}
        </div>
      </div>
    );
  }

  // ─── ФАЗА: КАТАСТРОФА ────────────────────────────────────────────────────────
  if (currentPhase === "catastrophe" && gameState.catastrophe) {
    const cat = gameState.catastrophe;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 24, position: "relative" }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center" }}>
          <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 72, height: 72, borderRadius: "50%", background: "linear-gradient(135deg,#ef4444,#f97316)", fontSize: "2rem", marginBottom: 16, boxShadow: "0 0 40px rgba(239,68,68,0.4)" }}>
            {cat.emoji}
          </div>
          <div style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.12em", color: "#f87171", textTransform: "uppercase", marginBottom: 8 }}>
            ⚠ Катастрофа
          </div>
          <h2 style={{ fontSize: "1.6rem", fontWeight: 800, lineHeight: 1.2, marginBottom: 16 }}>
            {cat.title}
          </h2>
        </div>
        <div style={{ background: "var(--bg2)", borderRadius: "var(--radius)", border: "1px solid rgba(239,68,68,0.3)", padding: 20 }}>
          <p style={{ fontSize: "1.05rem", lineHeight: 1.65, color: "var(--text)" }}>
            {cat.desc}
          </p>
        </div>
        {isHost ? (
          <button className="btn-primary" onClick={() => nextPhase("roles")}>Розподілити ролі →</button>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)" }}>Хост скоро розпочне роздачу ролей...</p>
        )}
      </div>
    );
  }

  // ─── ФАЗА: РОЛІ ──────────────────────────────────────────────────────────────
  if (currentPhase === "roles") {
    const myRole = gameState.roles?.find((r) => r.name === playerName);
    const readyList = gameState.readyPlayers || [];
    const isReady = readyList.includes(playerName);
    const allReady = readyList.length === gameState.players.length;

    const rows = myRole
      ? [
          { icon: "💼", label: "Професія", value: myRole.profession },
          { icon: "🩺", label: "Здоров'я", value: myRole.health },
          { icon: "😱", label: "Особливість", value: myRole.phobia },
          { icon: "🎒", label: "У рюкзаку", value: myRole.backpack },
        ]
      : [];

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 20, position: "relative" }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center" }}>
          <div style={{ display: "inline-block", background: "linear-gradient(135deg,var(--accent),var(--accent2))", borderRadius: "50%", width: 56, height: 56, lineHeight: "56px", fontSize: "1.5rem", marginBottom: 10 }}>🎭</div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 800 }}>Твоя роль</h2>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {rows.map((r) => (
            <div key={r.label} style={{ background: "var(--bg2)", borderRadius: "var(--radius-sm)", border: "1px solid var(--bg3)", padding: "14px 16px", display: "flex", gap: 12, alignItems: "flex-start" }}>
              <span style={{ fontSize: "1.3rem", flexShrink: 0, marginTop: 1 }}>{r.icon}</span>
              <div>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.1em", color: "var(--accent2)", textTransform: "uppercase", marginBottom: 3 }}>{r.label}</div>
                <div style={{ fontWeight: 600, fontSize: "0.97rem", lineHeight: 1.4 }}>{r.value}</div>
              </div>
            </div>
          ))}
        </div>

        <button className={isReady ? "btn-secondary" : "btn-primary"} onClick={toggleReady}>
          {isReady ? "Очікуємо інших... (Відмінити)" : "Я готовий"}
        </button>

        <div style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.9rem" }}>
          Готові: {readyList.length} / {gameState.players.length}
        </div>

        {isHost && (
          <button className="btn-primary" disabled={!allReady} onClick={() => nextPhase("discussion")}>
            Перейти до обговорення →
          </button>
        )}
      </div>
    );
  }

  // ─── ФАЗА: ОБГОВОРЕННЯ ───────────────────────────────────────────────────────
  if (currentPhase === "discussion") {
    const bunkerSpots = gameState.players.length - 1;
    const timeMins = gameState.discussionTime || 5;
    const myRole = gameState.roles?.find((r) => r.name === playerName);

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 24, position: "relative" }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2.5rem", marginBottom: 10 }}>💬</div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 800, marginBottom: 6 }}>Обговорення</h2>
          <p style={{ color: "var(--text2)", fontSize: "0.95rem", lineHeight: 1.5 }}>
            Обговоріть, хто найменш корисний
          </p>
        </div>

        <div style={{ display: "flex", gap: 16 }}>
          <div style={{ flex: 1, background: "var(--bg2)", borderRadius: "var(--radius)", border: "1px solid rgba(124,106,247,0.4)", padding: "16px 10px", textAlign: "center" }}>
            <div style={{ color: "var(--text2)", fontSize: "0.75rem", marginBottom: 4 }}>Місць у бункері</div>
            <div style={{ fontSize: "2rem", fontWeight: 800, color: "var(--accent2)", lineHeight: 1 }}>{bunkerSpots}</div>
            <div style={{ color: "var(--text2)", fontSize: "0.75rem", marginTop: 4 }}>з {gameState.players.length}</div>
          </div>

          <div style={{ flex: 2, background: "var(--bg2)", borderRadius: "var(--radius)", border: "1px solid var(--bg3)", padding: "16px 10px", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Timer endsAt={gameState.discussionEndsAt} totalSeconds={timeMins * 60} />
          </div>
        </div>

        {myRole && (
          <div style={{ background: "var(--bg2)", borderRadius: "var(--radius)", border: "1px solid var(--bg3)", padding: 16 }}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: "0.9rem", color: "var(--text2)", textAlign: "center" }}>Ваша роль для довідки</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {[
                { icon: "💼", label: "Проф.", value: myRole.profession },
                { icon: "🩺", label: "Здор.", value: myRole.health },
                { icon: "😱", label: "Фобія", value: myRole.phobia },
                { icon: "🎒", label: "Рюкз.", value: myRole.backpack },
              ].map((r) => (
                <div key={r.label} style={{ background: "var(--bg3)", borderRadius: "var(--radius-sm)", padding: "8px 10px", display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ fontSize: "0.65rem", fontWeight: 700, color: "var(--accent2)", textTransform: "uppercase", display: "flex", alignItems: "center", gap: 4 }}>
                    <span style={{ fontSize: "1rem" }}>{r.icon}</span> {r.label}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: "0.8rem", lineHeight: 1.2 }}>{r.value}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {isHost ? (
          <button className="btn-primary" onClick={() => nextPhase("voting")}>Перейти до голосування →</button>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.9rem" }}>Тільки хост може завершити обговорення</p>
        )}
      </div>
    );
  }

  // ─── ФАЗА: ГОЛОСУВАННЯ ───────────────────────────────────────────────────────
  if (currentPhase === "voting") {
    const votes = gameState.votes || {};
    const myVote = votes[playerName];
    const others = gameState.players.map((p) => p.name).filter((n) => n !== playerName);
    const votesCount = Object.keys(votes).length;
    const allVoted = votesCount === gameState.players.length;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 20, position: "relative" }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center" }}>
          <h2 style={{ fontSize: "1.3rem", fontWeight: 800, marginBottom: 6 }}>
            Обери кого вигнати
          </h2>
          <p style={{ color: "var(--text2)", fontSize: "0.85rem" }}>
            Твій вибір таємний до завершення.
          </p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {others.map((p) => {
            const selected = myVote === p;
            return (
              <button
                key={p}
                onClick={() => handleVote(p)}
                style={{
                  background: selected ? "linear-gradient(135deg,#ef4444,#f97316)" : "var(--bg2)",
                  border: selected ? "none" : "1px solid var(--bg3)",
                  borderRadius: "var(--radius)",
                  padding: "16px 20px",
                  color: selected ? "#fff" : "var(--text)",
                  fontSize: "1.05rem",
                  fontWeight: selected ? 700 : 500,
                  cursor: "pointer",
                  textAlign: "left",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                  fontFamily: "inherit",
                }}
              >
                <span style={{ fontSize: "1.4rem" }}>{selected ? "💀" : "👤"}</span>
                <span>{p}</span>
              </button>
            );
          })}
        </div>

        <div style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.9rem" }}>
          Проголосувало: {votesCount} / {gameState.players.length}
        </div>

        {isHost && (
          <button className="btn-primary" disabled={!allVoted} onClick={() => nextPhase("results")}>
            Завершити голосування ✓
          </button>
        )}
      </div>
    );
  }

  // ─── ФАЗА: РЕЗУЛЬТАТИ ────────────────────────────────────────────────────────
  if (currentPhase === "results") {
    const playersNames = gameState.players.map((p) => p.name);
    const tally = {};
    playersNames.forEach((p) => (tally[p] = 0));
    Object.values(gameState.votes || {}).forEach((voted) => {
      if (tally[voted] !== undefined) tally[voted]++;
    });

    const maxVotes = Math.max(...Object.values(tally));
    const candidates = playersNames.filter((p) => tally[p] === maxVotes);
    const ejected = candidates[0];
    const ejectedRole = gameState.roles?.find((r) => r.name === ejected);
    const sorted = [...playersNames].sort((a, b) => tally[b] - tally[a]);

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 24, position: "relative" }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center", background: "linear-gradient(135deg,rgba(239,68,68,0.15),rgba(249,115,22,0.15))", borderRadius: "var(--radius)", border: "1px solid rgba(239,68,68,0.3)", padding: "28px 20px" }}>
          <div style={{ fontSize: "3rem", marginBottom: 10 }}>☠️</div>
          <div style={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.12em", color: "#f87171", textTransform: "uppercase", marginBottom: 8 }}>
            Рішення прийнято
          </div>
          <h2 style={{ fontSize: "1.6rem", fontWeight: 800, lineHeight: 1.2 }}>
            {ejected} вигнаний<br />з бункера!
          </h2>
          {candidates.length > 1 && (
            <p style={{ color: "var(--text2)", fontSize: "0.85rem", marginTop: 8 }}>
              ⚖️ Нічия — вигнано {ejected}
            </p>
          )}
        </div>

        {ejectedRole && (
          <div style={{ background: "var(--bg2)", borderRadius: "var(--radius)", border: "1px solid var(--bg3)", overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--bg3)", fontWeight: 700, fontSize: "0.9rem", color: "#f87171" }}>
              🃏 Картка вигнаного
            </div>
            {[
              { icon: "💼", label: "Професія", value: ejectedRole.profession },
              { icon: "🩺", label: "Здоров'я", value: ejectedRole.health },
              { icon: "😱", label: "Особливість", value: ejectedRole.phobia },
              { icon: "🎒", label: "У рюкзаку", value: ejectedRole.backpack },
            ].map((r, i, arr) => (
              <div key={r.label} style={{ padding: "12px 16px", borderBottom: i < arr.length - 1 ? "1px solid var(--bg3)" : "none", display: "flex", gap: 12, alignItems: "flex-start" }}>
                <span style={{ fontSize: "1.1rem", flexShrink: 0 }}>{r.icon}</span>
                <div>
                  <div style={{ fontSize: "0.7rem", fontWeight: 700, letterSpacing: "0.1em", color: "var(--text2)", textTransform: "uppercase", marginBottom: 2 }}>{r.label}</div>
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{r.value}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ background: "var(--bg2)", borderRadius: "var(--radius)", border: "1px solid var(--bg3)", overflow: "hidden" }}>
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--bg3)", fontWeight: 700, fontSize: "0.9rem" }}>
            🗳️ Результати голосування
          </div>
          {sorted.map((p, i) => {
            const v = tally[p];
            const pct = playersNames.length > 0 ? (v / playersNames.length) * 100 : 0;
            const isEjected = p === ejected;
            return (
              <div key={p} style={{ padding: "12px 16px", borderBottom: i < sorted.length - 1 ? "1px solid var(--bg3)" : "none", display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ fontWeight: 700, flex: 1, color: isEjected ? "#f87171" : "var(--text)" }}>
                  {isEjected ? "☠️ " : ""}{p}
                </span>
                <div style={{ flex: 2, display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ flex: 1, height: 8, borderRadius: 999, background: "var(--bg3)", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, borderRadius: 999, background: isEjected ? "linear-gradient(90deg,#ef4444,#f97316)" : "linear-gradient(90deg,var(--accent),var(--accent2))" }} />
                  </div>
                  <span style={{ fontSize: "0.9rem", fontWeight: 700, color: isEjected ? "#f87171" : "var(--text2)", minWidth: 24, textAlign: "right" }}>
                    {v}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {isHost && (
          <button className="btn-primary" onClick={handleRestart}>🔄 Грати ще раз</button>
        )}
      </div>
    );
  }

  return null;
}
