// src/games/spy/local.jsx
// Локальний режим гри "Шпигун" (Pass-and-Play) — усі грають на одному пристрої по черзі.

import { useState, useEffect, useRef } from "react";
import {
  useLocalSession,
  loadLocalPlayers,
  saveLocalPlayers,
  loadLocalPref,
  saveLocalPref,
} from "../../lib/localSession";
import {
  categories as CATEGORIES,
  gadgets as GADGETS,
  spy_gadgets as SPY_GADGETS,
} from "./content.json";

const GAME_SLUG = "spy";

// ─── ЗБЕРЕЖЕННЯ ДАНИХ ─────────────────────────────────────────────────────────

function loadPlayers() {
  return loadLocalPlayers(GAME_SLUG, []);
}

function savePlayers(arr) {
  saveLocalPlayers(GAME_SLUG, arr);
}

function loadCats() {
  return loadLocalPref(GAME_SLUG, "cats", ["city", "professions", "food"]);
}

function saveCats(arr) {
  saveLocalPref(GAME_SLUG, "cats", arr);
}

function loadMode() {
  return loadLocalPref(GAME_SLUG, "mode", 1);
}

function saveMode(mode) {
  saveLocalPref(GAME_SLUG, "mode", mode);
}

// ─── ХЕЛПЕРИ ──────────────────────────────────────────────────────────────────

function getRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function loadSpyWeights() {
  const saved = loadLocalPref(GAME_SLUG, "weights", null);
  if (saved && typeof saved === "object" && !Array.isArray(saved)) return saved;
  try {
    const legacy = JSON.parse(localStorage.getItem("spyWeights") || "null");
    if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
      saveLocalPref(GAME_SLUG, "weights", legacy);
      localStorage.removeItem("spyWeights");
      return legacy;
    }
  } catch {
    // Ігноруємо обмеження приватного режиму
  }
  return {};
}

function getWeightedSpies(players, count) {
  const weights = { ...loadSpyWeights() };

  players.forEach((p) => {
    if (weights[p] === undefined) weights[p] = 100;
  });

  let available = [...players];
  const chosenSpies = [];

  for (let i = 0; i < count; i++) {
    if (available.length === 0) break;
    const totalWeight = available.reduce((sum, p) => sum + weights[p], 0);
    let r = Math.random() * totalWeight;
    let selected = available[0];
    for (const p of available) {
      r -= weights[p];
      if (r <= 0) {
        selected = p;
        break;
      }
    }
    chosenSpies.push(selected);
    available = available.filter((p) => p !== selected);
  }

  players.forEach((p) => {
    if (chosenSpies.includes(p)) {
      weights[p] = 20;
    } else {
      weights[p] = Math.min(300, weights[p] + 40);
    }
  });
  saveLocalPref(GAME_SLUG, "weights", weights);

  return chosenSpies;
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m + ":" + s.toString().padStart(2, "0");
}

const card = (extra = {}) => ({
  background: "var(--bg2)",
  border: "1px solid var(--bg3)",
  borderRadius: "var(--radius)",
  padding: "16px",
  ...extra,
});

const lbl = (color = "var(--text2)") => ({
  fontSize: "0.7rem",
  fontWeight: 700,
  color,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  marginBottom: 10,
});

// ─── ГОЛОВНИЙ КОМПОНЕНТ ───────────────────────────────────────────────────────

const INITIAL_SPY_SESSION = {
  phase: "setup",
  roundPlayers: [],
  roundMode: 1,
  roundTimerMinutes: 5,
  activeWord: null,
  activeCategory: null,
  playerRoles: [],
  currentPlayerIndex: 0,
  timerEndsAt: null,
};

export default function SpyLocalGame() {
  const [players, setPlayers] = useState(loadPlayers);
  const [selectedCats, setSelectedCats] = useState(loadCats);
  const [mode, setMode] = useState(loadMode);
  const [timerMinutes, setTimerMinutes] = useState(5);

  const [session, setSession, resetSession] = useLocalSession(
    GAME_SLUG,
    INITIAL_SPY_SESSION
  );

  const {
    phase,
    roundPlayers,
    roundMode,
    roundTimerMinutes,
    activeWord,
    activeCategory,
    playerRoles,
    currentPlayerIndex,
    timerEndsAt,
  } = session;

  const [timerSeconds, setTimerSeconds] = useState(() =>
    timerEndsAt ? Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000)) : 0
  );

  useEffect(() => savePlayers(players), [players]);
  useEffect(() => saveCats(selectedCats), [selectedCats]);
  useEffect(() => saveMode(mode), [mode]);

  useEffect(() => {
    if (phase !== "timer" || !timerEndsAt) return;
    const tick = () => {
      setTimerSeconds(Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 500);
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [phase, timerEndsAt]);

  // Генеруємо ролі для гравців
  function startGame() {
    // 1. Вибираємо випадкову категорію і слово
    const pool = CATEGORIES.filter((c) => selectedCats.includes(c.id));
    const randomCat = getRandom(pool);
    const randomWord = getRandom(randomCat.words);

    // 2. Розподіляємо ролі (Зважена рандомізація)
    const spyCount = mode === 3 ? 2 : 1;
    const chosenSpies = getWeightedSpies(players, spyCount);

    let chosenTraitor = null;
    if (mode === 4) {
      const nonSpies = players.filter((p) => !chosenSpies.includes(p));
      chosenTraitor = getRandom(nonSpies);
    }

    const finalRoles = players.map((p) => {
      let type = "civilian";
      if (chosenSpies.includes(p)) type = "spy";
      else if (p === chosenTraitor) type = "traitor";

      let gadget = null;
      if (mode === 2) {
        if (type === "spy") gadget = getRandom(SPY_GADGETS);
        else gadget = getRandom(GADGETS);
      }
      return {
        name: p,
        type,
        gadget,
      };
    });

    setSession({
      phase: "handoff",
      roundPlayers: [...players],
      roundMode: mode,
      roundTimerMinutes: timerMinutes,
      activeCategory: { id: randomCat.id, name: randomCat.name },
      activeWord: randomWord,
      playerRoles: finalRoles,
      currentPlayerIndex: 0,
      timerEndsAt: null,
    });
  }

  function startTimerPhase() {
    const endsAt = Date.now() + roundTimerMinutes * 60 * 1000;
    setTimerSeconds(roundTimerMinutes * 60);
    setSession((prev) => ({ ...prev, phase: "timer", timerEndsAt: endsAt }));
  }

  function stopTimer() {
    setSession((prev) => ({ ...prev, phase: "vote", timerEndsAt: null }));
  }

  if (phase === "setup") {
    return (
      <SetupScreen
        players={players}
        setPlayers={setPlayers}
        selectedCats={selectedCats}
        setSelectedCats={setSelectedCats}
        mode={mode}
        setMode={setMode}
        timerMinutes={timerMinutes}
        setTimerMinutes={setTimerMinutes}
        onStart={startGame}
      />
    );
  }
  if (phase === "handoff") {
    return (
      <HandoffScreen
        name={roundPlayers[currentPlayerIndex]}
        onReady={() => setSession((prev) => ({ ...prev, phase: "show_role" }))}
      />
    );
  }
  if (phase === "show_role") {
    const isLast = currentPlayerIndex === roundPlayers.length - 1;
    const spyNames = playerRoles
      .filter((r) => r.type === "spy")
      .map((r) => r.name);
    return (
      <RoleScreen
        playerData={playerRoles[currentPlayerIndex]}
        word={activeWord}
        categoryName={activeCategory?.name || ""}
        spyNames={spyNames}
        onNext={() => {
          if (isLast) {
            setSession((prev) => ({ ...prev, phase: "ready_to_start" }));
          } else {
            setSession((prev) => ({
              ...prev,
              currentPlayerIndex: prev.currentPlayerIndex + 1,
              phase: "handoff",
            }));
          }
        }}
      />
    );
  }
  if (phase === "ready_to_start") {
    return (
      <div
        style={{
          textAlign: "center",
          paddingTop: 40,
          display: "flex",
          flexDirection: "column",
          gap: 20,
        }}
      >
        <div style={{ fontSize: "4rem" }}>⏱️</div>
        <h2 style={{ fontSize: "1.8rem" }}>Всі дізнались ролі!</h2>
        <p style={{ color: "var(--text2)" }}>Поверніть телефон у центр столу.</p>
        <button
          className="btn-primary"
          onClick={startTimerPhase}
          style={{
            marginTop: 20,
            padding: 20,
            fontSize: "1.2rem",
            background: "linear-gradient(135deg, #7c3aed, #dc2626)",
          }}
        >
          🚀 СТАРТ ТАЙМЕРА
        </button>
      </div>
    );
  }
  if (phase === "timer") {
    return (
      <TimerScreen
        timerSeconds={timerSeconds}
        total={roundTimerMinutes * 60}
        onStop={stopTimer}
      />
    );
  }
  if (phase === "vote") {
    return (
      <VoteScreen
        onResult={() => setSession((prev) => ({ ...prev, phase: "result" }))}
      />
    );
  }
  if (phase === "result") {
    return (
      <ResultScreen
        playerRoles={playerRoles}
        word={activeWord}
        categoryName={activeCategory?.name || ""}
        mode={roundMode}
        onRestart={() => resetSession()}
      />
    );
  }

  return null;
}

// ─── SETUP ────────────────────────────────────────────────────────────────────

function SetupScreen({
  players,
  setPlayers,
  selectedCats,
  setSelectedCats,
  mode,
  setMode,
  timerMinutes,
  setTimerMinutes,
  onStart,
}) {
  const [nameInput, setNameInput] = useState("");
  const inputRef = useRef(null);

  function addPlayer() {
    const name = nameInput.trim();
    if (!name || players.includes(name)) return;
    setPlayers([...players, name]);
    setNameInput("");
    setTimeout(() => inputRef.current?.focus(), 0);
  }
  function removePlayer(name) {
    setPlayers(players.filter((p) => p !== name));
  }
  function toggleCat(id) {
    if (selectedCats.includes(id)) {
      if (selectedCats.length > 1) {
        setSelectedCats(selectedCats.filter((c) => c !== id));
      }
    } else {
      setSelectedCats([...selectedCats, id]);
    }
  }

  const minPlayersReq = mode === 3 || mode === 4 ? 4 : 3;
  const canStart = players.length >= minPlayersReq && selectedCats.length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Hero */}
      <div
        style={{
          background: "linear-gradient(135deg, #1c0533 0%, #0f0f13 100%)",
          border: "1px solid #4c1d82",
          borderRadius: "var(--radius)",
          padding: "24px 20px",
          textAlign: "center",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ fontSize: "3rem", marginBottom: 10 }}>🕵️</div>
        <h1
          style={{
            fontSize: "2rem",
            fontWeight: 900,
            background: "linear-gradient(90deg, #60a5fa, #c084fc)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            marginBottom: 10,
            letterSpacing: "-0.02em",
          }}
        >
          ШПИГУН ЛОКАЛЬНО
        </h1>
        <p style={{ color: "var(--text2)", fontSize: "0.9rem", lineHeight: 1.5 }}>
          Вгадай слово. Знайди зрадника. Не видай себе.
        </p>
      </div>

      {/* Гравці */}
      <div style={card()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <p style={{ ...lbl(), marginBottom: 0 }}>
            👥 Гравці (мін. {minPlayersReq})
          </p>
          {players.length > 0 && (
            <span style={{ fontSize: "0.7rem", color: "#60a5fa" }}>
              💾 {players.length} зб.
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input
            ref={inputRef}
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addPlayer()}
            placeholder="Ім'я гравця..."
            maxLength={15}
            style={{
              flex: 1,
              background: "var(--bg3)",
              border: "1px solid #3d3d5c",
              borderRadius: "var(--radius-sm)",
              padding: "12px",
              color: "var(--text)",
              fontSize: 16,
              outline: "none",
            }}
          />
          <button
            onClick={addPlayer}
            disabled={!nameInput.trim()}
            style={{
              background: "var(--accent)",
              border: "none",
              borderRadius: "var(--radius-sm)",
              padding: "0 20px",
              minHeight: 48,
              color: "#fff",
              fontSize: "1.4rem",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            +
          </button>
        </div>
        {players.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {players.map((p) => (
              <div
                key={p}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  background: "var(--bg3)",
                  borderRadius: 999,
                  padding: "6px 12px",
                }}
              >
                <span style={{ fontSize: "0.85rem" }}>{p}</span>
                <button
                  onClick={() => removePlayer(p)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--text2)",
                    cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Режим */}
      <div style={card()}>
        <p style={{ ...lbl(), marginBottom: 12 }}>⚙️ Режим гри</p>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {[
            { id: 1, name: "Класика", icon: "🕵️" },
            { id: 2, name: "Агент+", icon: "🔧" },
            { id: 3, name: "Два шпигуни", icon: "👥" },
            { id: 4, name: "Зрадник", icon: "🤝" },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m.id)}
              style={{
                background: mode === m.id ? "#3b82f6" : "var(--bg3)",
                border: `1px solid ${mode === m.id ? "#60a5fa" : "transparent"}`,
                borderRadius: "var(--radius-sm)",
                padding: "12px 10px",
                minHeight: 48,
                color: mode === m.id ? "#fff" : "var(--text2)",
                fontSize: "0.85rem",
                cursor: "pointer",
                fontWeight: mode === m.id ? 700 : 400,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                fontFamily: "inherit",
              }}
            >
              <span>{m.icon}</span> {m.name}
            </button>
          ))}
        </div>
      </div>

      {/* Категорії */}
      <div style={card()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <p style={{ ...lbl(), marginBottom: 0 }}>📁 Категорії слів</p>
          <span style={{ fontSize: "0.7rem", color: "var(--text2)" }}>
            Вибрано: {selectedCats.length}
          </span>
        </div>
        <p
          style={{ fontSize: "0.8rem", color: "var(--text2)", marginBottom: 12 }}
        >
          Гравці отримають конкретне слово з однієї з обраних категорій.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
          {CATEGORIES.map((cat) => {
            const isSel = selectedCats.includes(cat.id);
            return (
              <div
                key={cat.id}
                onClick={() => toggleCat(cat.id)}
                style={{
                  background: isSel ? "rgba(96,165,250,0.15)" : "var(--bg3)",
                  border: `1px solid ${isSel ? "#3b82f6" : "transparent"}`,
                  borderRadius: "var(--radius-sm)",
                  padding: "12px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  transition: "all 0.2s",
                  position: "relative",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: 8,
                    right: 8,
                    background: isSel
                      ? "rgba(59,130,246,0.15)"
                      : "rgba(255,255,255,0.05)",
                    border: `1px solid ${isSel ? "rgba(59,130,246,0.3)" : "rgba(255,255,255,0.1)"}`,
                    color: isSel ? "#93c5fd" : "var(--text2)",
                    fontSize: "0.65rem",
                    fontWeight: 600,
                    padding: "2px 6px",
                    borderRadius: "6px",
                  }}
                >
                  {cat.words?.length || 0} слів
                </div>
                <div
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 4,
                    border: `2px solid ${isSel ? "#3b82f6" : "#4c4c6d"}`,
                    background: isSel ? "#3b82f6" : "transparent",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {isSel && (
                    <span style={{ color: "#fff", fontSize: "14px" }}>✓</span>
                  )}
                </div>
                <span style={{ fontSize: "1.4rem" }}>{cat.emoji}</span>
                <div style={{ flex: 1, paddingRight: 45 }}>
                  <p
                    style={{
                      fontSize: "0.95rem",
                      fontWeight: 600,
                      color: isSel ? "#fff" : "var(--text)",
                      marginBottom: 2,
                    }}
                  >
                    {cat.name}
                  </p>
                  <p style={{ fontSize: "0.75rem", color: "var(--text2)" }}>
                    {cat.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Час */}
      <div style={card()}>
        <p style={lbl()}>⏱️ Час на обговорення</p>
        <div style={{ display: "flex", gap: 8 }}>
          {[3, 5, 7, 10].map((m) => (
            <button
              key={m}
              onClick={() => setTimerMinutes(m)}
              style={{
                flex: 1,
                background: timerMinutes === m ? "#3b82f6" : "var(--bg3)",
                border: `1px solid ${timerMinutes === m ? "#60a5fa" : "transparent"}`,
                borderRadius: "var(--radius-sm)",
                padding: "12px 0",
                minHeight: 48,
                color: timerMinutes === m ? "#fff" : "var(--text2)",
                fontSize: "0.9rem",
                cursor: "pointer",
                fontWeight: timerMinutes === m ? 700 : 400,
                fontFamily: "inherit",
              }}
            >
              {m} хв
            </button>
          ))}
        </div>
      </div>

      <button
        className="btn-primary"
        onClick={onStart}
        disabled={!canStart}
        style={{
          background: canStart
            ? "linear-gradient(135deg, #3b82f6, #8b5cf6)"
            : undefined,
          padding: "18px",
          fontSize: "1.1rem",
        }}
      >
        {canStart ? "В РОЗВІДКУ →" : `Потрібно мін. ${minPlayersReq} гравці`}
      </button>
    </div>
  );
}

// ─── HANDOFF ──────────────────────────────────────────────────────────────────

function HandoffScreen({ name, onReady }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "65vh",
        gap: 24,
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: "3.5rem", animation: "pulse 2s infinite" }}>📱</div>
      <div>
        <p
          style={{
            fontSize: "0.8rem",
            color: "var(--text2)",
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            marginBottom: 8,
          }}
        >
          Передайте пристрій гравцю
        </p>
        <p style={{ fontSize: "2.5rem", fontWeight: 900, color: "#60a5fa" }}>
          {name}
        </p>
      </div>
      <p style={{ fontSize: "0.9rem", color: "var(--text2)" }}>
        Інші не повинні підглядати!
      </p>
      <button
        className="btn-primary"
        onClick={onReady}
        style={{ background: "#3b82f6", maxWidth: 280 }}
      >
        Це я, показати роль →
      </button>
    </div>
  );
}

// ─── ПОКАЗ РОЛІ ───────────────────────────────────────────────────────────────

function RoleScreen({ playerData, word, categoryName, spyNames, onNext }) {
  const isSpy = playerData.type === "spy";
  const isTraitor = playerData.type === "traitor";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ textAlign: "center", padding: "10px 0" }}>
        <p style={{ fontSize: "0.85rem", color: "var(--text2)" }}>Гравець</p>
        <p style={{ fontSize: "1.5rem", fontWeight: 800 }}>{playerData.name}</p>
      </div>

      <div
        style={{
          background: isSpy
            ? "rgba(239,68,68,0.1)"
            : isTraitor
              ? "rgba(245,158,11,0.1)"
              : "rgba(16,185,129,0.1)",
          border: `2px solid ${isSpy ? "#ef4444" : isTraitor ? "#f59e0b" : "#10b981"}`,
          borderRadius: "var(--radius)",
          padding: "24px",
          textAlign: "center",
        }}
      >
        {isSpy ? (
          <>
            <div style={{ fontSize: "4rem", marginBottom: 10 }}>🕵️</div>
            <h2
              style={{
                fontSize: "1.8rem",
                fontWeight: 900,
                color: "#ef4444",
                marginBottom: 10,
              }}
            >
              ТИ — ШПИГУН
            </h2>
            <div
              style={{
                background: "rgba(0,0,0,0.3)",
                padding: "16px",
                borderRadius: "8px",
                border: "1px solid #4a4a4a",
                marginBottom: 20,
              }}
            >
              <p
                style={{
                  fontSize: "0.75rem",
                  color: "var(--text2)",
                  textTransform: "uppercase",
                }}
              >
                Категорія слова
              </p>
              <p
                style={{ fontSize: "1.4rem", fontWeight: 800, color: "#ef4444" }}
              >
                {categoryName}
              </p>
            </div>
            <p style={{ color: "var(--text2)", lineHeight: 1.5 }}>
              Твоя мета — зрозуміти про яке слово говорять інші гравці, і не
              видати себе.
            </p>
          </>
        ) : isTraitor ? (
          <>
            <div style={{ fontSize: "4rem", marginBottom: 10 }}>🤝</div>
            <h2
              style={{
                fontSize: "1.8rem",
                fontWeight: 900,
                color: "#f59e0b",
                marginBottom: 10,
              }}
            >
              ТИ — ЗРАДНИК
            </h2>
            <p
              style={{
                color: "var(--text2)",
                lineHeight: 1.5,
                marginBottom: 16,
              }}
            >
              Ти допомагаєш Шпигуну, але ніхто не має здогадатись!
            </p>
            {spyNames?.length > 0 && (
              <div
                style={{
                  background: "rgba(239,68,68,0.15)",
                  padding: "12px",
                  borderRadius: "8px",
                  border: "1px solid rgba(239,68,68,0.4)",
                  marginBottom: 12,
                }}
              >
                <p
                  style={{
                    fontSize: "0.7rem",
                    color: "#fca5a5",
                    textTransform: "uppercase",
                    fontWeight: 700,
                  }}
                >
                  Твій Шпигун 🕵️
                </p>
                <p
                  style={{
                    fontSize: "1.2rem",
                    fontWeight: 800,
                    color: "#f87171",
                    marginTop: 2,
                  }}
                >
                  {spyNames.join(", ")}
                </p>
              </div>
            )}
            <div
              style={{
                background: "rgba(0,0,0,0.3)",
                padding: "16px",
                borderRadius: "8px",
                border: "1px solid #4a4a4a",
              }}
            >
              <p
                style={{
                  fontSize: "0.75rem",
                  color: "var(--text2)",
                  textTransform: "uppercase",
                }}
              >
                Слово
              </p>
              <p
                style={{ fontSize: "1.6rem", fontWeight: 800, color: "#f0eeff" }}
              >
                {word}
              </p>
              <p
                style={{ fontSize: "0.85rem", color: "#60a5fa", marginTop: 4 }}
              >
                Категорія: {categoryName}
              </p>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: "3.5rem", marginBottom: 10 }}>✅</div>
            <h2
              style={{
                fontSize: "1.6rem",
                fontWeight: 800,
                color: "#10b981",
                marginBottom: 20,
              }}
            >
              Ти — Мирний Гравець
            </h2>
            <div
              style={{
                background: "rgba(0,0,0,0.3)",
                padding: "16px",
                borderRadius: "8px",
                border: "1px solid #4a4a4a",
              }}
            >
              <p
                style={{
                  fontSize: "0.75rem",
                  color: "var(--text2)",
                  textTransform: "uppercase",
                }}
              >
                Загадане слово
              </p>
              <p
                style={{ fontSize: "1.8rem", fontWeight: 900, color: "#f0eeff" }}
              >
                {word}
              </p>
              <p style={{ fontSize: "0.9rem", color: "#60a5fa", marginTop: 4 }}>
                Категорія: {categoryName}
              </p>
            </div>
            <p
              style={{
                color: "var(--text2)",
                fontSize: "0.85rem",
                marginTop: 20,
              }}
            >
              Задавай навідні питання, щоб знайти того, хто не знає цього слова.
            </p>
          </>
        )}
      </div>

      {playerData.gadget && (
        <div
          style={{
            background:
              "linear-gradient(135deg, rgba(6,182,212,0.15), rgba(59,130,246,0.1))",
            border: "1px solid #06b6d4",
            borderRadius: "var(--radius)",
            padding: "16px",
          }}
        >
          <p
            style={{
              fontSize: "0.75rem",
              color: "#22d3ee",
              textTransform: "uppercase",
              fontWeight: 800,
              marginBottom: 8,
            }}
          >
            Спецзавдання / Гаджет
          </p>
          <p style={{ fontSize: "0.95rem", color: "#f0eeff", lineHeight: 1.5 }}>
            {playerData.gadget}
          </p>
        </div>
      )}

      <button
        className="btn-secondary"
        onClick={onNext}
        style={{ marginTop: 10, padding: "18px", fontSize: "1.1rem" }}
      >
        Запам'ятав → Сховати
      </button>
    </div>
  );
}

// ─── ТАЙМЕР ───────────────────────────────────────────────────────────────────

function TimerScreen({ timerSeconds, total, onStop }) {
  const pct = total > 0 ? timerSeconds / total : 0;
  const isUrgent = timerSeconds < 60 && timerSeconds > 0;
  const isDone = timerSeconds === 0;
  const tColor = isDone ? "#ef4444" : isUrgent ? "#f59e0b" : "#60a5fa";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        style={{
          background: "var(--bg2)",
          border: `1px solid ${tColor}55`,
          borderRadius: "var(--radius)",
          padding: "24px 20px",
          textAlign: "center",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            height: 5,
            width: `${pct * 100}%`,
            background: tColor,
            transition: "width 1s linear",
          }}
        />
        <p
          style={{
            fontSize: "0.8rem",
            color: "var(--text2)",
            textTransform: "uppercase",
            letterSpacing: "0.1em",
            marginBottom: 10,
          }}
        >
          {isDone ? "ЧАС ВИЙШОВ" : "До кінця розмови"}
        </p>
        <p
          style={{
            fontSize: "4.5rem",
            fontWeight: 900,
            color: tColor,
            lineHeight: 1,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {formatTime(timerSeconds)}
        </p>
      </div>

      <button
        className="btn-secondary"
        onClick={onStop}
        style={{ borderColor: "#ef4444", color: "#ef4444", padding: 16 }}
      >
        {isDone ? "Перейти до голосування →" : "🛑 Зупинити достроково"}
      </button>
    </div>
  );
}

// ─── ГОЛОСУВАННЯ ──────────────────────────────────────────────────────────────

function VoteScreen({ onResult }) {
  return (
    <div
      style={{
        textAlign: "center",
        padding: "40px 10px",
        display: "flex",
        flexDirection: "column",
        gap: 20,
      }}
    >
      <div style={{ fontSize: "4rem" }}>⚖️</div>
      <h2 style={{ fontSize: "1.8rem", fontWeight: 800 }}>Голосування</h2>
      <p style={{ color: "var(--text2)", lineHeight: 1.6 }}>
        Обговоріть та проголосуйте одночасно (на рахунок 3 покажіть пальцем).
        <br />
        <br />
        Кого звинувачує більшість? Якщо це Шпигун — він має останній шанс
        вгадати Слово.
      </p>
      <button
        className="btn-primary"
        onClick={onResult}
        style={{
          marginTop: 20,
          background: "linear-gradient(135deg, #f59e0b, #ef4444)",
          padding: 18,
        }}
      >
        Розкрити карти →
      </button>
    </div>
  );
}

// ─── РЕЗУЛЬТАТИ ───────────────────────────────────────────────────────────────

function ResultScreen({ playerRoles, word, categoryName, mode, onRestart }) {
  const spies = playerRoles.filter((p) => p.type === "spy");
  const traitors = playerRoles.filter((p) => p.type === "traitor");
  const civs = playerRoles.filter((p) => p.type === "civilian");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ textAlign: "center", padding: "10px 0" }}>
        <h2 style={{ fontSize: "1.8rem", fontWeight: 900, marginBottom: 10 }}>
          РЕЗУЛЬТАТИ
        </h2>
      </div>

      <div
        style={{
          background: "rgba(239,68,68,0.1)",
          border: "1px solid #ef4444",
          borderRadius: "var(--radius)",
          padding: "16px",
        }}
      >
        <p style={{ ...lbl("#ef4444"), marginBottom: 6 }}>Шпигуни 🕵️</p>
        <p style={{ fontSize: "1.2rem", fontWeight: 800, color: "#fca5a5" }}>
          {spies.map((s) => s.name).join(", ")}
        </p>
      </div>

      {traitors.length > 0 && (
        <div
          style={{
            background: "rgba(245,158,11,0.1)",
            border: "1px solid #f59e0b",
            borderRadius: "var(--radius)",
            padding: "16px",
          }}
        >
          <p style={{ ...lbl("#f59e0b"), marginBottom: 6 }}>Зрадник 🤝</p>
          <p style={{ fontSize: "1.2rem", fontWeight: 800, color: "#fcd34d" }}>
            {traitors.map((t) => t.name).join(", ")}
          </p>
        </div>
      )}

      <div
        style={{
          background: "rgba(16,185,129,0.1)",
          border: "1px solid #10b981",
          borderRadius: "var(--radius)",
          padding: "16px",
        }}
      >
        <p style={{ ...lbl("#10b981"), marginBottom: 6 }}>
          Мирні (знали слово) ✅
        </p>
        <p style={{ fontSize: "1rem", color: "#a7f3d0" }}>
          {civs.map((c) => c.name).join(", ")}
        </p>
      </div>

      <div style={card()}>
        <p style={lbl()}>Загадане слово було:</p>
        <p
          style={{
            fontSize: "1.6rem",
            fontWeight: 800,
            color: "#fff",
            marginBottom: 4,
          }}
        >
          {word}
        </p>
        <p style={{ fontSize: "0.85rem", color: "#60a5fa" }}>{categoryName}</p>
      </div>

      {mode === 2 && (
        <div style={card()}>
          <p style={lbl()}>🔧 Розсекречені Гаджети</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {playerRoles.map((p) =>
              p.gadget ? (
                <div
                  key={p.name}
                  style={{
                    background: "var(--bg3)",
                    padding: 12,
                    borderRadius: 8,
                  }}
                >
                  <p
                    style={{
                      fontSize: "0.85rem",
                      fontWeight: 700,
                      color: "var(--text)",
                    }}
                  >
                    {p.name} {p.type === "spy" ? "🕵️" : "✅"}
                  </p>
                  <p
                    style={{
                      fontSize: "0.8rem",
                      color: "var(--text2)",
                      marginTop: 4,
                    }}
                  >
                    {p.gadget}
                  </p>
                </div>
              ) : null
            )}
          </div>
        </div>
      )}

      <button
        className="btn-primary"
        onClick={onRestart}
        style={{ padding: 18, marginTop: 10 }}
      >
        Зіграти ще раз 🔄
      </button>
    </div>
  );
}

