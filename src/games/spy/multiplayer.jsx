// src/games/spy/multiplayer.jsx
// Онлайн-режим гри "Шпигун" (Supabase Realtime) — кожен грає зі свого пристрою.

import { useState, useEffect, useCallback } from "react";
import { useMultiplayerRoom } from "../../lib/useMultiplayerRoom";
import { loadLocalPref, saveLocalPref } from "../../lib/localSession";
import RoomStatusBanner from "../../components/RoomStatusBanner";
import RoomLeaveButton from "../../components/RoomLeaveButton";
import RoomCodeCard from "../../components/RoomCodeCard";
import {
  categories as CATEGORIES,
  gadgets as GADGETS,
  spy_gadgets as SPY_GADGETS,
} from "./content.json";

const GAME_SLUG = "spy";
const LOBBY_TTL_MS = 10 * 60 * 1000;
const DEFAULT_CATS = ["city", "professions", "food"];

const MODES = [
  { id: 1, name: "Класика", icon: "🕵️", minPlayers: 3, desc: "1 Шпигун проти всіх" },
  { id: 2, name: "Агент+", icon: "🔧", minPlayers: 3, desc: "1 Шпигун + гаджети всім" },
  { id: 3, name: "Два шпигуни", icon: "👥", minPlayers: 4, desc: "2 Шпигуни не знають один одного" },
  { id: 4, name: "Зрадник", icon: "🤝", minPlayers: 4, desc: "Зрадник знає слово і Шпигуна" },
];

// ─── УТИЛІТИ ──────────────────────────────────────────────────────────────────

function getRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getValidSavedCats() {
  const validIds = new Set(CATEGORIES.map((c) => c.id));
  const saved = loadLocalPref(GAME_SLUG, "cats", DEFAULT_CATS);
  if (Array.isArray(saved)) {
    const filtered = saved.filter((id) => validIds.has(id));
    if (filtered.length > 0) return filtered;
  }
  return DEFAULT_CATS.filter((id) => validIds.has(id));
}

function getValidSavedMode() {
  const saved = loadLocalPref(GAME_SLUG, "mode", 1);
  return MODES.some((m) => m.id === saved) ? saved : 1;
}

function pickWeightedSpies(playerNames, count, prevWeights = {}) {
  const weights = { ...prevWeights };
  playerNames.forEach((p) => {
    if (typeof weights[p] !== "number") weights[p] = 100;
  });

  let available = [...playerNames];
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

  playerNames.forEach((p) => {
    if (chosenSpies.includes(p)) {
      weights[p] = 20;
    } else {
      weights[p] = Math.min(300, weights[p] + 40);
    }
  });

  return { chosenSpies, nextWeights: weights };
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function computeVoteSummary(players, votes) {
  const activeNames = players.map((p) => p.name);
  const tally = {};
  const votersByTarget = {};
  activeNames.forEach((n) => {
    tally[n] = 0;
    votersByTarget[n] = [];
  });

  Object.entries(votes || {}).forEach(([voter, target]) => {
    if (tally[target] !== undefined && activeNames.includes(voter)) {
      tally[target] += 1;
      votersByTarget[target].push(voter);
    }
  });

  const maxVotes = Math.max(0, ...Object.values(tally));
  const topCandidates =
    maxVotes > 0 ? activeNames.filter((n) => tally[n] === maxVotes) : [];
  const sorted = [...activeNames].sort((a, b) => tally[b] - tally[a]);

  return { tally, votersByTarget, maxVotes, topCandidates, sorted };
}

// ─── СТИЛІ ────────────────────────────────────────────────────────────────────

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

const inputStyle = {
  padding: 12,
  borderRadius: "var(--radius-sm)",
  background: "var(--bg2)",
  border: "1px solid var(--bg3)",
  color: "var(--text)",
  fontSize: 16,
  width: "100%",
  boxSizing: "border-box",
  outline: "none",
};

// ─── СИНХРОНІЗОВАНИЙ ТАЙМЕР ───────────────────────────────────────────────────

function SpyTimer({ endsAt, totalSeconds }) {
  const calcLeft = useCallback(() => {
    if (!endsAt) return totalSeconds;
    return Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  }, [endsAt, totalSeconds]);

  const [left, setLeft] = useState(calcLeft);

  useEffect(() => {
    const tick = () => setLeft(calcLeft());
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
  }, [calcLeft]);

  const pct = totalSeconds > 0 ? Math.min(1, left / totalSeconds) : 0;
  const isDone = left === 0;
  const isUrgent = left < 60 && left > 0;
  const tColor = isDone ? "#ef4444" : isUrgent ? "#f59e0b" : "#60a5fa";

  return (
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
          transition: "width 0.5s linear",
        }}
      />
      <p
        style={{
          fontSize: "0.78rem",
          color: "var(--text2)",
          textTransform: "uppercase",
          letterSpacing: "0.1em",
          margin: "0 0 10px",
        }}
      >
        {isDone ? "ЧАС ВИЙШОВ" : "До кінця обговорення"}
      </p>
      <p
        style={{
          fontSize: "4.2rem",
          fontWeight: 900,
          color: tColor,
          lineHeight: 1,
          margin: 0,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {formatTime(left)}
      </p>
    </div>
  );
}

// ─── КАРТКА РОЛІ ГРАВЦЯ ───────────────────────────────────────────────────────

function SecretRoleCard({ roleData, word, categoryName, spyNames, compact = false }) {
  if (!roleData) return null;
  const isSpy = roleData.type === "spy";
  const isTraitor = roleData.type === "traitor";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div
        style={{
          background: isSpy
            ? "rgba(239,68,68,0.1)"
            : isTraitor
              ? "rgba(245,158,11,0.1)"
              : "rgba(16,185,129,0.1)",
          border: `2px solid ${isSpy ? "#ef4444" : isTraitor ? "#f59e0b" : "#10b981"}`,
          borderRadius: "var(--radius)",
          padding: compact ? "16px" : "24px 20px",
          textAlign: "center",
        }}
      >
        {isSpy ? (
          <>
            <div style={{ fontSize: compact ? "2.4rem" : "3.6rem", marginBottom: 8 }}>🕵️</div>
            <h2
              style={{
                fontSize: compact ? "1.35rem" : "1.7rem",
                fontWeight: 900,
                color: "#ef4444",
                margin: "0 0 12px",
              }}
            >
              ТИ — ШПИГУН
            </h2>
            <div
              style={{
                background: "rgba(0,0,0,0.3)",
                padding: "12px 16px",
                borderRadius: "10px",
                border: "1px solid #4a4a4a",
                marginBottom: compact ? 8 : 14,
              }}
            >
              <p style={{ fontSize: "0.7rem", color: "var(--text2)", textTransform: "uppercase", margin: "0 0 4px" }}>
                Категорія слова
              </p>
              <p style={{ fontSize: "1.25rem", fontWeight: 800, color: "#ef4444", margin: 0 }}>
                {categoryName}
              </p>
            </div>
            {!compact && (
              <p style={{ color: "var(--text2)", fontSize: "0.9rem", lineHeight: 1.5, margin: 0 }}>
                Зрозумій, про яке слово говорять інші гравці, і не видай себе.
              </p>
            )}
          </>
        ) : isTraitor ? (
          <>
            <div style={{ fontSize: compact ? "2.4rem" : "3.6rem", marginBottom: 8 }}>🤝</div>
            <h2
              style={{
                fontSize: compact ? "1.35rem" : "1.7rem",
                fontWeight: 900,
                color: "#f59e0b",
                margin: "0 0 10px",
              }}
            >
              ТИ — ЗРАДНИК
            </h2>
            {!compact && (
              <p style={{ color: "var(--text2)", fontSize: "0.9rem", lineHeight: 1.5, margin: "0 0 14px" }}>
                Допомагай Шпигуну непомітно, щоб ніхто не здогадався!
              </p>
            )}
            {spyNames.length > 0 && (
              <div
                style={{
                  background: "rgba(239,68,68,0.15)",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  border: "1px solid rgba(239,68,68,0.4)",
                  marginBottom: 10,
                }}
              >
                <p style={{ fontSize: "0.68rem", color: "#fca5a5", textTransform: "uppercase", fontWeight: 700, margin: "0 0 2px" }}>
                  Твій Шпигун 🕵️
                </p>
                <p style={{ fontSize: "1.15rem", fontWeight: 800, color: "#f87171", margin: 0 }}>
                  {spyNames.join(", ")}
                </p>
              </div>
            )}
            <div
              style={{
                background: "rgba(0,0,0,0.3)",
                padding: "12px 16px",
                borderRadius: "10px",
                border: "1px solid #4a4a4a",
              }}
            >
              <p style={{ fontSize: "0.7rem", color: "var(--text2)", textTransform: "uppercase", margin: "0 0 4px" }}>
                Загадане слово
              </p>
              <p style={{ fontSize: "1.5rem", fontWeight: 800, color: "#f0eeff", margin: 0 }}>
                {word}
              </p>
              <p style={{ fontSize: "0.82rem", color: "#60a5fa", margin: "4px 0 0" }}>
                Категорія: {categoryName}
              </p>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: compact ? "2.2rem" : "3.2rem", marginBottom: 8 }}>✅</div>
            <h2
              style={{
                fontSize: compact ? "1.25rem" : "1.55rem",
                fontWeight: 800,
                color: "#10b981",
                margin: "0 0 14px",
              }}
            >
              Ти — Мирний Гравець
            </h2>
            <div
              style={{
                background: "rgba(0,0,0,0.3)",
                padding: "12px 16px",
                borderRadius: "10px",
                border: "1px solid #4a4a4a",
              }}
            >
              <p style={{ fontSize: "0.7rem", color: "var(--text2)", textTransform: "uppercase", margin: "0 0 4px" }}>
                Загадане слово
              </p>
              <p style={{ fontSize: "1.65rem", fontWeight: 900, color: "#f0eeff", margin: 0 }}>
                {word}
              </p>
              <p style={{ fontSize: "0.85rem", color: "#60a5fa", margin: "4px 0 0" }}>
                Категорія: {categoryName}
              </p>
            </div>
            {!compact && (
              <p style={{ color: "var(--text2)", fontSize: "0.85rem", margin: "14px 0 0", lineHeight: 1.5 }}>
                Став обережні навідні питання, щоб знайти того, хто не знає слова.
              </p>
            )}
          </>
        )}
      </div>

      {roleData.gadget && (
        <div
          style={{
            background: "linear-gradient(135deg, rgba(6,182,212,0.15), rgba(59,130,246,0.1))",
            border: "1px solid #06b6d4",
            borderRadius: "var(--radius)",
            padding: "14px 16px",
          }}
        >
          <p style={{ fontSize: "0.72rem", color: "#22d3ee", textTransform: "uppercase", fontWeight: 800, margin: "0 0 6px" }}>
            🔧 Спецзавдання / Гаджет
          </p>
          <p style={{ fontSize: "0.92rem", color: "#f0eeff", lineHeight: 1.45, margin: 0 }}>
            {roleData.gadget}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── ЗГОРТАНА ПІДКАЗКА РОЛІ ───────────────────────────────────────────────────

function CollapsibleMyRole({ roleData, word, categoryName, spyNames }) {
  const [open, setOpen] = useState(false);
  if (!roleData) return null;

  return (
    <div style={card({ padding: 12 })}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={{
          width: "100%",
          minHeight: 48,
          background: open ? "var(--bg3)" : "transparent",
          border: "none",
          borderRadius: "var(--radius-sm)",
          color: "var(--text)",
          fontSize: "0.92rem",
          fontWeight: 700,
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 12px",
          fontFamily: "inherit",
        }}
      >
        <span>{open ? "🙈 Приховати мою роль" : "👁️ Підглянути свою роль"}</span>
        <span style={{ color: "var(--text2)", fontSize: "0.8rem" }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ marginTop: 12 }}>
          <SecretRoleCard
            roleData={roleData}
            word={word}
            categoryName={categoryName}
            spyNames={spyNames}
            compact
          />
        </div>
      )}
    </div>
  );
}

// ─── ГОЛОВНИЙ КОМПОНЕНТ ───────────────────────────────────────────────────────

export default function SpyMultiplayer() {
  const [codeInput, setCodeInput] = useState("");
  const [hideRoleCard, setHideRoleCard] = useState(false);

  const {
    roomCode,
    playerName,
    setPlayerName,
    gameState,
    isHost,
    busy,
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
    maxPlayers: 10,
    lobbyTtlMs: LOBBY_TTL_MS,
    createInitialState: () => ({
      settings: {
        mode: getValidSavedMode(),
        selectedCats: getValidSavedCats(),
        timerMinutes: 5,
      },
      spyWeights: {},
      roundMode: 1,
      roundTimerMinutes: 5,
      activeCategory: null,
      activeWord: null,
      playerRoles: [],
      firstSpeaker: null,
      readyPlayers: [],
      votes: {},
      timerEndsAt: null,
    }),
    onPlayerLeave: (state, leavingName) => {
      const nextVotes = {};
      Object.entries(state.votes || {}).forEach(([voter, target]) => {
        if (voter !== leavingName && target !== leavingName) {
          nextVotes[voter] = target;
        }
      });
      return {
        ...state,
        players: (state.players || []).filter((p) => p.name !== leavingName),
        readyPlayers: (state.readyPlayers || []).filter((n) => n !== leavingName),
        votes: nextVotes,
      };
    },
    messages: {
      roomNotFound: "Кімнату не знайдено.",
      gameAlreadyStarted: "Гра в цій кімнаті вже почалася.",
      nameTaken: (name) => `Гравець "${name}" вже є в кімнаті.`,
      roomFull: (max) => `Кімната заповнена (макс. ${max} гравців).`,
      hostDissolved: "Хост розпустив кімнату.",
      lobbyExpired: "Час очікування в лобі вийшов (10 хв). Кімнату видалено.",
      allPlayersLeft: "Залишився лише один гравець. Гру завершено.",
    },
  });

  // Скидаємо приховування картки при переході до нової роздачі
  const phase = gameState?.phase;
  useEffect(() => {
    if (phase === "roles") {
      setHideRoleCard(false);
    }
  }, [phase]);

  // ─── ДІЇ ХОСТА ──────────────────────────────────────────────────────────────

  function updateSettings(partial) {
    if (!isHost || !gameState) return;
    const nextSettings = {
      ...(gameState.settings || { mode: 1, selectedCats: DEFAULT_CATS, timerMinutes: 5 }),
      ...partial,
    };
    if (partial.mode !== undefined) saveLocalPref(GAME_SLUG, "mode", partial.mode);
    if (partial.selectedCats !== undefined) saveLocalPref(GAME_SLUG, "cats", partial.selectedCats);
    updateRoom({
      ...gameState,
      settings: nextSettings,
    });
  }

  function toggleCategory(catId) {
    if (!isHost || !gameState) return;
    const current = gameState.settings?.selectedCats || DEFAULT_CATS;
    if (current.includes(catId)) {
      if (current.length <= 1) return;
      updateSettings({ selectedCats: current.filter((id) => id !== catId) });
    } else {
      updateSettings({ selectedCats: [...current, catId] });
    }
  }

  function startRound() {
    if (!isHost || !gameState) return;
    const settings = gameState.settings || { mode: 1, selectedCats: DEFAULT_CATS, timerMinutes: 5 };
    const modeCfg = MODES.find((m) => m.id === settings.mode) || MODES[0];
    const playerNames = (gameState.players || []).map((p) => p.name);
    if (playerNames.length < modeCfg.minPlayers) return;

    const pool = CATEGORIES.filter((c) => settings.selectedCats?.includes(c.id));
    if (pool.length === 0) return;

    const randomCat = getRandom(pool);
    const randomWord = getRandom(randomCat.words);

    const spyCount = settings.mode === 3 ? 2 : 1;
    const { chosenSpies, nextWeights } = pickWeightedSpies(
      playerNames,
      spyCount,
      gameState.spyWeights || {}
    );

    let chosenTraitor = null;
    if (settings.mode === 4) {
      const nonSpies = playerNames.filter((p) => !chosenSpies.includes(p));
      chosenTraitor = getRandom(nonSpies);
    }

    const finalRoles = playerNames.map((name) => {
      let type = "civilian";
      if (chosenSpies.includes(name)) type = "spy";
      else if (name === chosenTraitor) type = "traitor";

      let gadget = null;
      if (settings.mode === 2) {
        gadget = type === "spy" ? getRandom(SPY_GADGETS) : getRandom(GADGETS);
      }
      return { name, type, gadget };
    });

    const firstSpeaker = getRandom(playerNames);

    updateRoom({
      ...gameState,
      phase: "roles",
      spyWeights: nextWeights,
      roundMode: settings.mode,
      roundTimerMinutes: settings.timerMinutes || 5,
      activeCategory: { id: randomCat.id, name: randomCat.name, emoji: randomCat.emoji },
      activeWord: randomWord,
      playerRoles: finalRoles,
      firstSpeaker,
      readyPlayers: [],
      votes: {},
      timerEndsAt: null,
    });
  }

  function startDiscussion() {
    if (!isHost || !gameState) return;
    const mins = gameState.roundTimerMinutes || 5;
    updateRoom({
      ...gameState,
      phase: "discussion",
      timerEndsAt: Date.now() + mins * 60 * 1000,
    });
  }

  function startVoting() {
    if (!isHost || !gameState) return;
    updateRoom({
      ...gameState,
      phase: "voting",
      timerEndsAt: null,
      votes: {},
    });
  }

  function showVerdict() {
    if (!isHost || !gameState) return;
    updateRoom({
      ...gameState,
      phase: "verdict",
    });
  }

  function revealResults() {
    if (!isHost || !gameState) return;
    updateRoom({
      ...gameState,
      phase: "result",
    });
  }

  function handleRestart() {
    if (!isHost || !gameState) return;
    updateRoom({
      ...gameState,
      phase: "lobby",
      activeCategory: null,
      activeWord: null,
      playerRoles: [],
      firstSpeaker: null,
      readyPlayers: [],
      votes: {},
      timerEndsAt: null,
      lobbyExpiresAt: Date.now() + LOBBY_TTL_MS,
    });
  }

  // ─── ДІЇ ГРАВЦЯ (RACE-SAFE) ─────────────────────────────────────────────────

  function toggleReady() {
    if (!gameState) return;
    const currentlyReady = (gameState.readyPlayers || []).includes(playerName);
    const wantReady = !currentlyReady;
    patchRoom(
      (cur) => {
        if (cur.phase !== "roles") return null;
        const list = cur.readyPlayers || [];
        const has = list.includes(playerName);
        if (has === wantReady) return cur;
        return {
          ...cur,
          readyPlayers: wantReady
            ? [...list, playerName]
            : list.filter((n) => n !== playerName),
        };
      },
      {
        verify: (latest) =>
          latest.phase !== "roles" ||
          (latest.readyPlayers || []).includes(playerName) === wantReady,
      }
    );
  }

  function castVote(targetName) {
    if (!gameState || targetName === playerName) return;
    patchRoom(
      (cur) => {
        if (cur.phase !== "voting") return null;
        return {
          ...cur,
          votes: { ...(cur.votes || {}), [playerName]: targetName },
        };
      },
      {
        verify: (latest) =>
          latest.phase !== "voting" || latest.votes?.[playerName] === targetName,
      }
    );
  }

  // ─── ЕКРАН 1: ПІДКЛЮЧЕННЯ / СТВОРЕННЯ КІМНАТИ ──────────────────────────────

  if (!roomCode) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div
          style={{
            background: "linear-gradient(135deg, #1c0533 0%, #0f0f13 100%)",
            border: "1px solid #4c1d82",
            borderRadius: "var(--radius)",
            padding: "24px 20px",
            textAlign: "center",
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
              margin: "0 0 8px",
              letterSpacing: "-0.02em",
            }}
          >
            ШПИГУН ОНЛАЙН
          </h1>
          <p style={{ color: "var(--text2)", fontSize: "0.9rem", margin: 0, lineHeight: 1.5 }}>
            3–10 гравців · кожен грає зі свого пристрою
          </p>
        </div>

        <div style={card({ display: "flex", flexDirection: "column", gap: 8 })}>
          <label style={{ ...lbl(), marginBottom: 2 }}>Твоє ім'я</label>
          <input
            placeholder="Як тебе звати?"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            maxLength={18}
            autoComplete="off"
            style={{ ...inputStyle, background: "var(--bg3)" }}
          />
        </div>

        <button
          className="btn-primary"
          onClick={() => createRoom()}
          disabled={!playerName.trim() || busy}
          style={{
            background:
              playerName.trim() && !busy
                ? "linear-gradient(135deg, #3b82f6, #8b5cf6)"
                : undefined,
            minHeight: 52,
          }}
        >
          {busy ? "Підключення..." : "🏠 Створити кімнату"}
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
          <span style={{ color: "var(--text2)", fontSize: "0.85rem" }}>
            або приєднайся за кодом
          </span>
          <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <input
            placeholder="XXXX"
            value={codeInput}
            onChange={(e) =>
              setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
            }
            onKeyDown={(e) =>
              e.key === "Enter" &&
              playerName.trim() &&
              codeInput.trim().length >= 4 &&
              joinRoom(playerName, codeInput)
            }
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
            disabled={!playerName.trim() || codeInput.trim().length < 4 || busy}
            style={{
              width: "auto",
              padding: "0 20px",
              minHeight: 48,
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            Увійти →
          </button>
        </div>

        {error && (
          <div
            style={{
              background: "rgba(239,68,68,0.1)",
              border: "1px solid rgba(239,68,68,0.3)",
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

  // ─── ЕКРАН 2: ВІДНОВЛЕННЯ СЕСІЇ ─────────────────────────────────────────────

  if (!gameState) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          textAlign: "center",
          padding: "36px 0",
        }}
      >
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

  // Спільні обчислені дані для активної кімнати
  const myRole = gameState.playerRoles?.find((r) => r.name === playerName) || null;
  const spyNames = (gameState.playerRoles || [])
    .filter((r) => r.type === "spy")
    .map((r) => r.name);
  const settings = gameState.settings || {
    mode: 1,
    selectedCats: DEFAULT_CATS,
    timerMinutes: 5,
  };
  const currentModeCfg = MODES.find((m) => m.id === settings.mode) || MODES[0];

  // ─── ФАЗА: ЛОБІ ─────────────────────────────────────────────────────────────

  if (phase === "lobby") {
    const canStart =
      gameState.players.length >= currentModeCfg.minPlayers &&
      (settings.selectedCats?.length || 0) > 0;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        {/* Код кімнати */}
        <RoomCodeCard code={roomCode} />

        {/* Гравці */}
        <div style={card({ padding: 0, overflow: "hidden" })}>
          <div
            style={{
              padding: "12px 16px",
              borderBottom: "1px solid var(--bg3)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span style={{ fontWeight: 700 }}>👥 Гравці</span>
            <span style={{ color: "var(--text2)", fontSize: "0.85rem" }}>
              {gameState.players.length}/10 (мін. {currentModeCfg.minPlayers})
            </span>
          </div>
          {gameState.players.map((p, i) => (
            <div
              key={p.name}
              style={{
                padding: "12px 16px",
                borderBottom:
                  i < gameState.players.length - 1 ? "1px solid var(--bg3)" : "none",
                display: "flex",
                alignItems: "center",
                gap: 12,
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background:
                    p.name === gameState.host
                      ? "linear-gradient(135deg, #3b82f6, #8b5cf6)"
                      : "var(--bg3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {i + 1}
              </span>
              <span style={{ fontWeight: 600, flex: 1 }}>
                {p.name}
                {p.name === playerName && (
                  <span style={{ color: "#60a5fa", fontSize: "0.8rem", marginLeft: 6 }}>
                    (Ви)
                  </span>
                )}
              </span>
              {p.name === gameState.host && (
                <span
                  style={{
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    color: "#c084fc",
                    background: "rgba(167,139,250,0.15)",
                    padding: "3px 8px",
                    borderRadius: 999,
                  }}
                >
                  Хост
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Режим гри */}
        <div style={card()}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <p style={{ ...lbl(), marginBottom: 0 }}>⚙️ Режим гри</p>
            {!isHost && (
              <span style={{ fontSize: "0.72rem", color: "var(--text2)" }}>Обирає хост</span>
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {MODES.map((m) => {
              const isSel = settings.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={!isHost}
                  onClick={() => updateSettings({ mode: m.id })}
                  style={{
                    background: isSel ? "#3b82f6" : "var(--bg3)",
                    border: `1px solid ${isSel ? "#60a5fa" : "transparent"}`,
                    borderRadius: "var(--radius-sm)",
                    padding: "10px",
                    minHeight: 48,
                    color: isSel ? "#fff" : "var(--text2)",
                    fontSize: "0.85rem",
                    cursor: isHost ? "pointer" : "default",
                    fontWeight: isSel ? 700 : 400,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: !isHost && !isSel ? 0.55 : 1,
                    fontFamily: "inherit",
                  }}
                >
                  <span>{m.icon}</span> {m.name}
                </button>
              );
            })}
          </div>
          <p style={{ fontSize: "0.78rem", color: "var(--text2)", margin: "10px 0 0" }}>
            {currentModeCfg.icon} {currentModeCfg.desc} (мін. {currentModeCfg.minPlayers} гр.)
          </p>
        </div>

        {/* Час на обговорення */}
        <div style={card()}>
          <p style={lbl()}>⏱️ Час на обговорення</p>
          <div style={{ display: "flex", gap: 8 }}>
            {[3, 5, 7, 10].map((m) => {
              const isSel = (settings.timerMinutes || 5) === m;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={!isHost}
                  onClick={() => updateSettings({ timerMinutes: m })}
                  style={{
                    flex: 1,
                    background: isSel ? "#3b82f6" : "var(--bg3)",
                    border: `1px solid ${isSel ? "#60a5fa" : "transparent"}`,
                    borderRadius: "var(--radius-sm)",
                    padding: "12px 0",
                    minHeight: 48,
                    color: isSel ? "#fff" : "var(--text2)",
                    fontSize: "0.9rem",
                    cursor: isHost ? "pointer" : "default",
                    fontWeight: isSel ? 700 : 400,
                    opacity: !isHost && !isSel ? 0.55 : 1,
                    fontFamily: "inherit",
                  }}
                >
                  {m} хв
                </button>
              );
            })}
          </div>
        </div>

        {/* Категорії слів */}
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
            <span style={{ fontSize: "0.72rem", color: "var(--text2)" }}>
              Вибрано: {settings.selectedCats?.length || 0}
            </span>
          </div>

          {isHost ? (
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
              {CATEGORIES.map((cat) => {
                const isSel = settings.selectedCats?.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    style={{
                      background: isSel ? "rgba(96,165,250,0.15)" : "var(--bg3)",
                      border: `1px solid ${isSel ? "#3b82f6" : "transparent"}`,
                      borderRadius: "var(--radius-sm)",
                      padding: "12px",
                      minHeight: 56,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      textAlign: "left",
                      position: "relative",
                      fontFamily: "inherit",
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
                        <span style={{ color: "#fff", fontSize: "13px" }}>✓</span>
                      )}
                    </div>
                    <span style={{ fontSize: "1.35rem" }}>{cat.emoji}</span>
                    <div style={{ flex: 1, paddingRight: 48 }}>
                      <p
                        style={{
                          fontSize: "0.92rem",
                          fontWeight: 600,
                          color: isSel ? "#fff" : "var(--text)",
                          margin: "0 0 2px",
                        }}
                      >
                        {cat.name}
                      </p>
                      <p style={{ fontSize: "0.74rem", color: "var(--text2)", margin: 0 }}>
                        {cat.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {CATEGORIES.filter((c) => settings.selectedCats?.includes(c.id)).map((cat) => (
                <span
                  key={cat.id}
                  style={{
                    background: "rgba(96,165,250,0.15)",
                    border: "1px solid rgba(59,130,246,0.4)",
                    borderRadius: 999,
                    padding: "6px 12px",
                    fontSize: "0.82rem",
                    color: "#dbeafe",
                    fontWeight: 600,
                  }}
                >
                  {cat.emoji} {cat.name}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Старт */}
        {isHost ? (
          <button
            className="btn-primary"
            onClick={startRound}
            disabled={!canStart}
            style={{
              background: canStart
                ? "linear-gradient(135deg, #3b82f6, #8b5cf6)"
                : undefined,
              padding: "18px",
              fontSize: "1.05rem",
            }}
          >
            {canStart
              ? "🚀 В РОЗВІДКУ →"
              : `Потрібно мін. ${currentModeCfg.minPlayers} гравці`}
          </button>
        ) : (
          <div style={card({ textAlign: "center" })}>
            <p style={{ color: "var(--text2)", margin: 0, fontSize: "0.92rem" }}>
              Очікуємо, поки хост ({gameState.host}) розпочне раунд...
            </p>
          </div>
        )}
      </div>
    );
  }

  // ─── ФАЗА: РОЗДАЧА РОЛЕЙ ────────────────────────────────────────────────────

  if (phase === "roles") {
    const readyList = gameState.readyPlayers || [];
    const isReady = readyList.includes(playerName);
    const activeNames = gameState.players.map((p) => p.name);
    const readyCount = activeNames.filter((n) => readyList.includes(n)).length;
    const allReady = readyCount === activeNames.length && activeNames.length > 0;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center" }}>
          <p style={{ fontSize: "0.8rem", color: "var(--text2)", textTransform: "uppercase", letterSpacing: "0.1em", margin: "0 0 4px" }}>
            Твоя секретна роль
          </p>
          <p style={{ fontSize: "1.3rem", fontWeight: 800, margin: 0 }}>{playerName}</p>
        </div>

        {hideRoleCard ? (
          <div
            style={card({
              textAlign: "center",
              padding: "36px 20px",
              borderStyle: "dashed",
            })}
          >
            <div style={{ fontSize: "3rem", marginBottom: 10 }}>🙈</div>
            <p style={{ fontWeight: 700, margin: "0 0 6px" }}>Картку приховано</p>
            <p style={{ color: "var(--text2)", fontSize: "0.85rem", margin: 0 }}>
              Натисни нижче, щоб знову подивитися свою роль
            </p>
          </div>
        ) : (
          <SecretRoleCard
            roleData={myRole}
            word={gameState.activeWord}
            categoryName={gameState.activeCategory?.name || ""}
            spyNames={spyNames}
          />
        )}

        <button
          type="button"
          className="btn-secondary"
          onClick={() => setHideRoleCard((v) => !v)}
          style={{ minHeight: 48 }}
        >
          {hideRoleCard ? "👁️ Показати роль" : "🙈 Приховати екран від інших"}
        </button>

        <button
          type="button"
          className={isReady ? "btn-secondary" : "btn-primary"}
          onClick={toggleReady}
          style={{
            minHeight: 52,
            background: !isReady
              ? "linear-gradient(135deg, #10b981, #059669)"
              : undefined,
          }}
        >
          {isReady ? "✓ Готовий (скасувати)" : "✓ Я запам'ятав роль"}
        </button>

        {/* Статус готовності гравців */}
        <div style={card()}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ ...lbl(), marginBottom: 0 }}>Готовність гравців</span>
            <span style={{ fontSize: "0.8rem", fontWeight: 700, color: allReady ? "#10b981" : "#60a5fa" }}>
              {readyCount} / {activeNames.length}
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {activeNames.map((n) => {
              const r = readyList.includes(n);
              return (
                <span
                  key={n}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 999,
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    background: r ? "rgba(16,185,129,0.15)" : "var(--bg3)",
                    border: `1px solid ${r ? "rgba(16,185,129,0.45)" : "transparent"}`,
                    color: r ? "#6ee7b7" : "var(--text2)",
                  }}
                >
                  {r ? "✓ " : "⏳ "}
                  {n}
                </span>
              );
            })}
          </div>
        </div>

        {isHost ? (
          <button
            className="btn-primary"
            disabled={!allReady}
            onClick={startDiscussion}
            style={{
              background: allReady
                ? "linear-gradient(135deg, #7c3aed, #dc2626)"
                : undefined,
              padding: "18px",
              fontSize: "1.05rem",
            }}
          >
            {allReady
              ? "🚀 Старт таймера обговорення →"
              : `Очікуємо всіх (${readyCount}/${activeNames.length})`}
          </button>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.88rem", margin: 0 }}>
            {allReady
              ? "Усі готові! Хост ось-ось запустить таймер..."
              : "Очікуємо, поки всі запам'ятають свої ролі..."}
          </p>
        )}
      </div>
    );
  }

  // ─── ФАЗА: ОБГОВОРЕННЯ (ТАЙМЕР) ─────────────────────────────────────────────

  if (phase === "discussion") {
    const roundModeCfg = MODES.find((m) => m.id === gameState.roundMode) || MODES[0];

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <SpyTimer
          endsAt={gameState.timerEndsAt}
          totalSeconds={(gameState.roundTimerMinutes || 5) * 60}
        />

        {/* Інфо раунду */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={card({ padding: "12px 14px" })}>
            <p style={{ ...lbl(), marginBottom: 4 }}>Категорія</p>
            <p style={{ margin: 0, fontWeight: 700, fontSize: "0.95rem", color: "#60a5fa" }}>
              {gameState.activeCategory?.emoji ? `${gameState.activeCategory.emoji} ` : ""}
              {gameState.activeCategory?.name || "—"}
            </p>
          </div>
          <div style={card({ padding: "12px 14px" })}>
            <p style={{ ...lbl(), marginBottom: 4 }}>Першим питає</p>
            <p style={{ margin: 0, fontWeight: 700, fontSize: "0.95rem", color: "#c084fc" }}>
              🎤 {gameState.firstSpeaker || gameState.players[0]?.name}
            </p>
          </div>
        </div>

        <div style={card({ padding: "12px 16px" })}>
          <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text2)", lineHeight: 1.5 }}>
            Режим: <strong style={{ color: "var(--text)" }}>{roundModeCfg.icon} {roundModeCfg.name}</strong>.
            Ставте одне одному обережні питання по черзі, щоб вирахувати Шпигуна і не видати слово.
          </p>
        </div>

        <CollapsibleMyRole
          roleData={myRole}
          word={gameState.activeWord}
          categoryName={gameState.activeCategory?.name || ""}
          spyNames={spyNames}
        />

        {isHost ? (
          <button
            className="btn-secondary"
            onClick={startVoting}
            style={{
              borderColor: "#f59e0b",
              color: "#fbbf24",
              padding: 16,
              fontSize: "1rem",
              fontWeight: 700,
            }}
          >
            🗳️ Перейти до голосування →
          </button>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.88rem", margin: 0 }}>
            Хост ({gameState.host}) запустить голосування, коли час вийде або компанія буде готова.
          </p>
        )}
      </div>
    );
  }

  // ─── ФАЗА: ТАЄМНЕ ГОЛОСУВАННЯ ───────────────────────────────────────────────

  if (phase === "voting") {
    const votes = gameState.votes || {};
    const myVote = votes[playerName] || null;
    const activeNames = gameState.players.map((p) => p.name);
    const candidates = activeNames.filter((n) => n !== playerName);
    const votedPlayers = activeNames.filter((n) => Boolean(votes[n]));
    const allVoted = votedPlayers.length === activeNames.length && activeNames.length > 0;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2.8rem", marginBottom: 6 }}>⚖️</div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 800, margin: "0 0 6px" }}>
            Хто Шпигун?
          </h2>
          <p style={{ color: "var(--text2)", fontSize: "0.88rem", margin: 0 }}>
            Обери підозрюваного. Голос таємний до підрахунку.
          </p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {candidates.map((name) => {
            const selected = myVote === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => castVote(name)}
                style={{
                  background: selected
                    ? "linear-gradient(135deg, #ef4444, #f97316)"
                    : "var(--bg2)",
                  border: selected ? "1px solid #f87171" : "1px solid var(--bg3)",
                  borderRadius: "var(--radius)",
                  padding: "16px 20px",
                  minHeight: 56,
                  color: selected ? "#fff" : "var(--text)",
                  fontSize: "1.02rem",
                  fontWeight: selected ? 700 : 500,
                  cursor: "pointer",
                  textAlign: "left",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                  fontFamily: "inherit",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontSize: "1.3rem" }}>{selected ? "🎯" : "🕵️"}</span>
                  <span>{name}</span>
                </span>
                {selected && (
                  <span style={{ fontSize: "0.78rem", fontWeight: 700, opacity: 0.9 }}>
                    Обрано
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div style={card()}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ ...lbl(), marginBottom: 0 }}>Проголосували</span>
            <span style={{ fontSize: "0.82rem", fontWeight: 700, color: allVoted ? "#10b981" : "#60a5fa" }}>
              {votedPlayers.length} / {activeNames.length}
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {activeNames.map((n) => {
              const done = Boolean(votes[n]);
              return (
                <span
                  key={n}
                  style={{
                    padding: "5px 11px",
                    borderRadius: 999,
                    fontSize: "0.8rem",
                    fontWeight: 600,
                    background: done ? "rgba(96,165,250,0.16)" : "var(--bg3)",
                    border: `1px solid ${done ? "rgba(96,165,250,0.4)" : "transparent"}`,
                    color: done ? "#93c5fd" : "var(--text2)",
                  }}
                >
                  {done ? "✓ " : "⏳ "}
                  {n}
                </span>
              );
            })}
          </div>
        </div>

        <CollapsibleMyRole
          roleData={myRole}
          word={gameState.activeWord}
          categoryName={gameState.activeCategory?.name || ""}
          spyNames={spyNames}
        />

        {isHost ? (
          <button
            className="btn-primary"
            disabled={!allVoted}
            onClick={showVerdict}
            style={{
              background: allVoted
                ? "linear-gradient(135deg, #f59e0b, #ef4444)"
                : undefined,
              padding: 18,
            }}
          >
            {allVoted
              ? "⚖️ Підрахувати голоси →"
              : `Чекаємо голоси (${votedPlayers.length}/${activeNames.length})`}
          </button>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.88rem", margin: 0 }}>
            {allVoted
              ? "Усі проголосували! Хост відкриває результати..."
              : "Очікуємо, поки всі зроблять вибір..."}
          </p>
        )}
      </div>
    );
  }

  // ─── ФАЗА: ПІДСУМОК ГОЛОСУВАННЯ (ДО РОЗКРИТТЯ СЛОВА) ───────────────────────

  if (phase === "verdict") {
    const { tally, votersByTarget, topCandidates, sorted } = computeVoteSummary(
      gameState.players,
      gameState.votes
    );
    const isTie = topCandidates.length !== 1;
    const accusedName = !isTie ? topCandidates[0] : null;
    const accusedRole = accusedName
      ? gameState.playerRoles?.find((r) => r.name === accusedName)
      : null;
    const caughtSpy = accusedRole?.type === "spy";
    const caughtTraitor = accusedRole?.type === "traitor";

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        {/* Вердикт */}
        <div
          style={{
            background: isTie
              ? "rgba(148,163,184,0.12)"
              : caughtSpy
                ? "rgba(239,68,68,0.12)"
                : caughtTraitor
                  ? "rgba(245,158,11,0.12)"
                  : "rgba(59,130,246,0.12)",
            border: `1px solid ${
              isTie
                ? "rgba(148,163,184,0.4)"
                : caughtSpy
                  ? "#ef4444"
                  : caughtTraitor
                    ? "#f59e0b"
                    : "#3b82f6"
            }`,
            borderRadius: "var(--radius)",
            padding: "24px 18px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "3.2rem", marginBottom: 10 }}>
            {isTie ? "⚖️" : caughtSpy ? "🎯" : caughtTraitor ? "🤝" : "😅"}
          </div>
          {isTie ? (
            <>
              <h2 style={{ fontSize: "1.45rem", fontWeight: 900, margin: "0 0 8px" }}>
                Нічия у голосуванні!
              </h2>
              <p style={{ color: "var(--text2)", fontSize: "0.9rem", margin: 0, lineHeight: 1.5 }}>
                {topCandidates.length > 1
                  ? `Порівну голосів набрали: ${topCandidates.join(", ")}. Нікого не викрито.`
                  : "Голоси не визначили підозрюваного."}
              </p>
            </>
          ) : caughtSpy ? (
            <>
              <h2 style={{ fontSize: "1.5rem", fontWeight: 900, color: "#f87171", margin: "0 0 8px" }}>
                Викрито Шпигуна: {accusedName}!
              </h2>
              <p style={{ color: "var(--text2)", fontSize: "0.9rem", margin: 0, lineHeight: 1.55 }}>
                Секретне слово ще приховано! Дайте <strong style={{ color: "var(--text)" }}>{accusedName}</strong> останній шанс назвати слово вголос, а потім розкрийте всі карти.
              </p>
            </>
          ) : caughtTraitor ? (
            <>
              <h2 style={{ fontSize: "1.5rem", fontWeight: 900, color: "#fbbf24", margin: "0 0 8px" }}>
                Викрито Зрадника: {accusedName}!
              </h2>
              <p style={{ color: "var(--text2)", fontSize: "0.9rem", margin: 0, lineHeight: 1.55 }}>
                Мирні розкусили помічника Шпигуна! Слово все ще приховано — готові розкрити всі ролі?
              </p>
            </>
          ) : (
            <>
              <h2 style={{ fontSize: "1.45rem", fontWeight: 900, color: "#93c5fd", margin: "0 0 8px" }}>
                {accusedName} — Мирний гравець!
              </h2>
              <p style={{ color: "var(--text2)", fontSize: "0.9rem", margin: 0, lineHeight: 1.55 }}>
                Компанія помилилася — Шпигун залишився нерозкритим!
              </p>
            </>
          )}
        </div>

        {/* Підрахунок голосів */}
        <div style={card({ padding: 0, overflow: "hidden" })}>
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--bg3)", fontWeight: 700, fontSize: "0.9rem" }}>
            🗳️ Розподіл голосів
          </div>
          {sorted.map((name, i) => {
            const count = tally[name] || 0;
            const voters = votersByTarget[name] || [];
            const pct = gameState.players.length > 0 ? (count / gameState.players.length) * 100 : 0;
            const isTop = topCandidates.includes(name);
            return (
              <div
                key={name}
                style={{
                  padding: "12px 16px",
                  borderBottom: i < sorted.length - 1 ? "1px solid var(--bg3)" : "none",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontWeight: 700, flex: 1, color: isTop ? "#f87171" : "var(--text)" }}>
                    {isTop ? "🎯 " : ""}
                    {name}
                  </span>
                  <div style={{ flex: 2, display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ flex: 1, height: 8, borderRadius: 999, background: "var(--bg3)", overflow: "hidden" }}>
                      <div
                        style={{
                          height: "100%",
                          width: `${pct}%`,
                          borderRadius: 999,
                          background: isTop
                            ? "linear-gradient(90deg, #ef4444, #f97316)"
                            : "linear-gradient(90deg, #3b82f6, #8b5cf6)",
                        }}
                      />
                    </div>
                    <span style={{ fontSize: "0.9rem", fontWeight: 700, minWidth: 20, textAlign: "right", color: isTop ? "#f87171" : "var(--text2)" }}>
                      {count}
                    </span>
                  </div>
                </div>
                {voters.length > 0 && (
                  <p style={{ margin: "6px 0 0", fontSize: "0.75rem", color: "var(--text2)" }}>
                    Голосували: {voters.join(", ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {isHost ? (
          <button
            className="btn-primary"
            onClick={revealResults}
            style={{
              background: "linear-gradient(135deg, #3b82f6, #8b5cf6)",
              padding: 18,
              fontSize: "1.05rem",
            }}
          >
            🃏 Розкрити слово та всі ролі →
          </button>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.88rem", margin: 0 }}>
            Очікуємо, поки хост розкриє слово та всі ролі...
          </p>
        )}
      </div>
    );
  }

  // ─── ФАЗА: ПОВНІ РЕЗУЛЬТАТИ ─────────────────────────────────────────────────

  if (phase === "result") {
    const roles = gameState.playerRoles || [];
    const spies = roles.filter((r) => r.type === "spy");
    const traitors = roles.filter((r) => r.type === "traitor");
    const civs = roles.filter((r) => r.type === "civilian");
    const canQuickRematch = gameState.players.length >= currentModeCfg.minPlayers;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

        <div style={{ textAlign: "center", padding: "6px 0" }}>
          <h2 style={{ fontSize: "1.8rem", fontWeight: 900, margin: 0 }}>РЕЗУЛЬТАТИ</h2>
        </div>

        <div style={card({ textAlign: "center", borderColor: "rgba(96,165,250,0.4)" })}>
          <p style={lbl()}>Загадане слово було:</p>
          <p style={{ fontSize: "1.8rem", fontWeight: 900, color: "#fff", margin: "0 0 6px" }}>
            {gameState.activeWord}
          </p>
          <p style={{ fontSize: "0.88rem", color: "#60a5fa", margin: 0 }}>
            {gameState.activeCategory?.emoji ? `${gameState.activeCategory.emoji} ` : ""}
            {gameState.activeCategory?.name || ""}
          </p>
        </div>

        <div
          style={{
            background: "rgba(239,68,68,0.1)",
            border: "1px solid #ef4444",
            borderRadius: "var(--radius)",
            padding: "16px",
          }}
        >
          <p style={{ ...lbl("#ef4444"), marginBottom: 6 }}>
            {spies.length > 1 ? "Шпигуни 🕵️" : "Шпигун 🕵️"}
          </p>
          <p style={{ fontSize: "1.2rem", fontWeight: 800, color: "#fca5a5", margin: 0 }}>
            {spies.map((s) => s.name).join(", ") || "—"}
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
            <p style={{ fontSize: "1.2rem", fontWeight: 800, color: "#fcd34d", margin: 0 }}>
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
          <p style={{ ...lbl("#10b981"), marginBottom: 6 }}>Мирні (знали слово) ✅</p>
          <p style={{ fontSize: "1rem", color: "#a7f3d0", margin: 0 }}>
            {civs.map((c) => c.name).join(", ") || "—"}
          </p>
        </div>

        {gameState.roundMode === 2 && (
          <div style={card()}>
            <p style={lbl()}>🔧 Розсекречені Гаджети</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {roles.map((p) =>
                p.gadget ? (
                  <div
                    key={p.name}
                    style={{ background: "var(--bg3)", padding: 12, borderRadius: 8 }}
                  >
                    <p style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--text)", margin: 0 }}>
                      {p.name} {p.type === "spy" ? "🕵️" : "✅"}
                    </p>
                    <p style={{ fontSize: "0.8rem", color: "var(--text2)", margin: "4px 0 0" }}>
                      {p.gadget}
                    </p>
                  </div>
                ) : null
              )}
            </div>
          </div>
        )}

        {isHost ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 6 }}>
            <button
              className="btn-primary"
              onClick={startRound}
              disabled={!canQuickRematch}
              style={{
                background: canQuickRematch
                  ? "linear-gradient(135deg, #3b82f6, #8b5cf6)"
                  : undefined,
                padding: 18,
              }}
            >
              ⚡ Новий раунд одразу
            </button>
            <button
              className="btn-secondary"
              onClick={handleRestart}
              style={{ padding: 16 }}
            >
              ⚙️ Повернутись у лобі (змінити налаштування)
            </button>
          </div>
        ) : (
          <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.9rem", margin: 0 }}>
            Очікуємо хоста ({gameState.host}) для наступного раунду...
          </p>
        )}
      </div>
    );
  }

  return null;
}

