import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../../lib/supabase";
import {
  saveRoomSession,
  loadRoomSession,
  clearRoomSession,
  cleanupStaleRooms,
} from "../../lib/roomSession";
import GameRules from "../../components/GameRules";
import content from "./content.json";

const GAME_SLUG = "fake-fact";
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;
const LOBBY_TTL_MS = 10 * 60 * 1000; // 10 хв очікування в лобі
const HEARTBEAT_MS = 5 * 60 * 1000; // 5 хв оновлення updated_at активної гри
const VOTE_SECONDS = 35;

const CATEGORIES = content.categories;
const FACTS = content.facts;
const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const CATEGORY_COUNTS = FACTS.reduce((acc, f) => {
  acc[f.category] = (acc[f.category] || 0) + 1;
  return acc;
}, {});

// ─── УТИЛІТИ ─────────────────────────────────────────────────────────────────

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalizeText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[«»"'`.,!?;:—–\-()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanSubmittedText(str) {
  return String(str || "").trim().replace(/\.+$/, "").trim();
}

function formatVoteOption(str) {
  const cleaned = cleanSubmittedText(str);
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function isTruthMatch(inputText, fact) {
  const norm = normalizeText(inputText);
  if (!norm || !fact) return false;
  const targets = [fact.answer, ...(fact.aliases || [])].map(normalizeText).filter(Boolean);
  return targets.some((t) => t === norm);
}

function isAutoFakeMatch(inputText, fact) {
  const norm = normalizeText(inputText);
  if (!norm || !fact) return false;
  const autoList = (fact.autoFakes || []).map(normalizeText).filter(Boolean);
  return autoList.some((t) => t === norm);
}

function createFreshPlayer(name) {
  return {
    name,
    score: 0,
    truthsFound: 0,
    fooledCount: 0,
    timesFooled: 0,
    likesReceived: 0,
  };
}

function pickFactForRound(selectedCategories, usedFactIds) {
  const allowedCats = selectedCategories?.length
    ? selectedCategories
    : CATEGORIES.map((c) => c.id);
  const inCats = FACTS.filter((f) => allowedCats.includes(f.category));
  const pool = inCats.length > 0 ? inCats : FACTS;
  const unused = pool.filter((f) => !(usedFactIds || []).includes(f.id));
  const source = unused.length > 0 ? unused : pool;
  const picked = source[Math.floor(Math.random() * source.length)];
  const nextUsed = unused.length > 0 ? [...(usedFactIds || []), picked.id] : [picked.id];
  return { fact: picked, nextUsed };
}

function buildVoteOptions(round) {
  const submissions = round.submissions || {};
  const truthNorm = normalizeText(round.answer);
  const grouped = new Map();

  for (const [authorName, sub] of Object.entries(submissions)) {
    const text = String(sub?.text || "").trim();
    const norm = normalizeText(text);
    if (!norm || norm === truthNorm) continue;

    if (!grouped.has(norm)) {
      grouped.set(norm, {
        text,
        authors: [authorName],
        autoAuthors: sub.isAuto ? [authorName] : [],
      });
    } else {
      const entry = grouped.get(norm);
      if (!entry.authors.includes(authorName)) entry.authors.push(authorName);
      if (sub.isAuto && !entry.autoAuthors.includes(authorName)) {
        entry.autoAuthors.push(authorName);
      }
    }
  }

  const options = [];
  let idx = 0;
  for (const entry of grouped.values()) {
    options.push({
      id: `lie_${idx++}`,
      text: entry.text,
      isTruth: false,
      authors: entry.authors,
      autoAuthors: entry.autoAuthors,
      isSystem: false,
    });
  }

  // Якщо гравців мало або хтось не встиг написати — додаємо авто-фейки, щоб було мінімум 3 варіанти з правдою
  const needMore = Math.max(0, 2 - options.length);
  if (needMore > 0 && Array.isArray(round.autoFakes)) {
    const usedNorms = new Set([truthNorm, ...grouped.keys()]);
    let added = 0;
    for (const fakeText of shuffle(round.autoFakes)) {
      if (added >= needMore) break;
      const n = normalizeText(fakeText);
      if (!n || usedNorms.has(n)) continue;
      usedNorms.add(n);
      options.push({
        id: `sys_${idx++}`,
        text: fakeText,
        isTruth: false,
        authors: [],
        autoAuthors: [],
        isSystem: true,
      });
      added++;
    }
  }

  options.push({
    id: "truth",
    text: round.answer,
    isTruth: true,
    authors: [],
    autoAuthors: [],
    isSystem: false,
  });

  return shuffle(options);
}

function computeRoundResults(gameState) {
  const round = gameState.round;
  const mult = round.isDouble ? 2 : 1;
  const truthReward = 1000 * mult;
  const foolReward = 500 * mult;

  const optionsById = Object.fromEntries((round.options || []).map((o) => [o.id, o]));
  const votes = round.votes || {};

  const delta = {};
  for (const p of gameState.players) {
    delta[p.name] = {
      truthPts: 0,
      foolPts: 0,
      fooledNames: [],
      foundTruth: false,
      fooledBy: null,
      total: 0,
    };
  }

  for (const [voterName, optionId] of Object.entries(votes)) {
    const opt = optionsById[optionId];
    if (!opt || !delta[voterName]) continue;

    if (opt.isTruth) {
      delta[voterName].truthPts += truthReward;
      delta[voterName].foundTruth = true;
    } else {
      delta[voterName].fooledBy = opt.authors?.length ? opt.authors.join(", ") : "гра";
      const autoSet = new Set(opt.autoAuthors || []);
      for (const authorName of opt.authors || []) {
        if (authorName === voterName || !delta[authorName]) continue;
        // Якщо гравець скористався авто-підказкою — 0 очок за ошуканих
        if (autoSet.has(authorName)) continue;
        delta[authorName].foolPts += foolReward;
        delta[authorName].fooledNames.push(voterName);
      }
    }
  }

  const updatedPlayers = gameState.players.map((p) => {
    const d = delta[p.name] || { truthPts: 0, foolPts: 0, fooledNames: [], foundTruth: false, fooledBy: null };
    d.total = d.truthPts + d.foolPts;
    return {
      ...p,
      score: (p.score || 0) + d.total,
      truthsFound: (p.truthsFound || 0) + (d.foundTruth ? 1 : 0),
      fooledCount: (p.fooledCount || 0) + d.fooledNames.length,
      timesFooled: (p.timesFooled || 0) + (d.fooledBy ? 1 : 0),
    };
  });

  return { updatedPlayers, roundDelta: delta };
}

function applyLikesToPlayers(players, round) {
  const likes = round?.likes || {};
  const optionsById = Object.fromEntries((round?.options || []).map((o) => [o.id, o]));
  const bonus = {};

  for (const [liker, optionId] of Object.entries(likes)) {
    const opt = optionsById[optionId];
    if (!opt || opt.isTruth) continue;
    for (const author of opt.authors || []) {
      if (author === liker) continue;
      bonus[author] = (bonus[author] || 0) + 1;
    }
  }

  return players.map((p) => ({
    ...p,
    likesReceived: (p.likesReceived || 0) + (bonus[p.name] || 0),
  }));
}

// ─── СПІЛЬНІ СТИЛІ ────────────────────────────────────────────────────────────

const inputStyle = {
  padding: 12,
  borderRadius: "var(--radius-sm)",
  background: "var(--bg)",
  border: "1px solid var(--bg3)",
  color: "var(--text)",
  fontSize: 16,
  width: "100%",
  boxSizing: "border-box",
  fontFamily: "inherit",
};

const cardStyle = {
  background: "var(--bg2)",
  borderRadius: "var(--radius)",
  border: "1px solid var(--bg3)",
  padding: 18,
};

const labelStyle = {
  fontSize: "0.75rem",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "var(--text2)",
};

// ─── ДОПОМІЖНІ КОМПОНЕНТИ ────────────────────────────────────────────────────

function SyncTimer({ endsAt, totalSeconds }) {
  const calcLeft = useCallback(() => {
    if (!endsAt) return 0;
    return Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  }, [endsAt]);

  const [left, setLeft] = useState(calcLeft);

  useEffect(() => {
    setLeft(calcLeft());
    const tick = () => setLeft(calcLeft());
    const id = setInterval(tick, 400);
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [calcLeft]);

  const pct = totalSeconds > 0 ? Math.min(100, (left / totalSeconds) * 100) : 0;
  const urgent = left <= 10;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.85rem" }}>
        <span style={{ color: "var(--text2)", fontWeight: 600 }}>⏱ Час</span>
        <span
          style={{
            fontWeight: 800,
            fontVariantNumeric: "tabular-nums",
            color: urgent ? "#f87171" : "var(--accent2)",
            fontSize: "1rem",
          }}
        >
          {left}с
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: "var(--bg3)", overflow: "hidden" }}>
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            borderRadius: 999,
            background: urgent
              ? "linear-gradient(90deg, #f87171, #ef4444)"
              : "linear-gradient(90deg, var(--accent), var(--accent2))",
            transition: "width 0.4s linear, background 0.3s",
          }}
        />
      </div>
    </div>
  );
}

function FactCard({ round, roundNumber, totalRounds, revealedAnswer }) {
  const cat = CATEGORY_MAP[round.category] || { emoji: "🧨", name: "Факт" };
  const parts = String(round.text || "").split("______");

  return (
    <div
      style={{
        ...cardStyle,
        background: revealedAnswer
          ? "linear-gradient(145deg, rgba(16,185,129,0.12), var(--bg2))"
          : "linear-gradient(145deg, rgba(124,106,247,0.12), var(--bg2))",
        border: revealedAnswer
          ? "1px solid rgba(16,185,129,0.4)"
          : "1px solid rgba(167,139,250,0.35)",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span
          style={{
            fontSize: "0.75rem",
            fontWeight: 700,
            color: "var(--accent2)",
            background: "rgba(124,106,247,0.18)",
            padding: "4px 10px",
            borderRadius: 999,
          }}
        >
          {cat.emoji} {cat.name}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {round.isDouble && (
            <span
              style={{
                fontSize: "0.72rem",
                fontWeight: 800,
                color: "#fbbf24",
                background: "rgba(245,158,11,0.18)",
                border: "1px solid rgba(245,158,11,0.35)",
                padding: "3px 9px",
                borderRadius: 999,
              }}
            >
              ⚡ x2 ФІНАЛ
            </span>
          )}
          <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text2)" }}>
            Раунд {roundNumber}/{totalRounds}
          </span>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: "1.1rem", lineHeight: 1.55, fontWeight: 600, color: "var(--text)" }}>
        {parts.map((chunk, i) => (
          <span key={i}>
            {chunk}
            {i < parts.length - 1 &&
              (revealedAnswer ? (
                <span
                  style={{
                    display: "inline",
                    padding: "2px 8px",
                    borderRadius: 8,
                    background: "rgba(16,185,129,0.22)",
                    color: "#34d399",
                    fontWeight: 800,
                    borderBottom: "2px solid #10b981",
                  }}
                >
                  {revealedAnswer}
                </span>
              ) : (
                <span
                  style={{
                    display: "inline-block",
                    padding: "0 10px",
                    margin: "0 2px",
                    borderRadius: 8,
                    background: "rgba(124,106,247,0.25)",
                    color: "var(--accent2)",
                    fontWeight: 800,
                    borderBottom: "2px dashed var(--accent2)",
                    letterSpacing: "0.08em",
                  }}
                >
                  ???
                </span>
              ))}
          </span>
        ))}
      </p>
    </div>
  );
}

function ConnectionBanner({ status, onRetry }) {
  if (status === "connected") return null;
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
        border: `1px solid ${isOffline ? "rgba(239,68,68,0.35)" : "rgba(245,158,11,0.35)"}`,
        color: isOffline ? "#fca5a5" : "#fcd34d",
        fontSize: "0.85rem",
        fontWeight: 600,
      }}
    >
      <span>
        {isOffline
          ? "📡 Немає інтернету. Сесію збережено — чекаємо зв'язок..."
          : "🔄 Відновлення з'єднання з кімнатою..."}
      </span>
      <button
        onClick={onRetry}
        style={{
          background: "var(--bg2)",
          color: "var(--text)",
          border: "1px solid var(--bg3)",
          borderRadius: 8,
          padding: "6px 10px",
          fontSize: "0.8rem",
          fontWeight: 600,
          cursor: "pointer",
          fontFamily: "inherit",
          flexShrink: 0,
        }}
      >
        Оновити
      </button>
    </div>
  );
}

function LeaveButtonPortal({ isHost, leaveRoom }) {
  const slot = document.getElementById("game-header-action");
  if (!slot) return null;
  return createPortal(
    <button
      className="back-btn"
      onClick={() => {
        const msg = isHost
          ? "Ви дійсно хочете розпустити кімнату?"
          : "Ви дійсно хочете вийти з кімнати?";
        if (window.confirm(msg)) leaveRoom();
      }}
      style={{ color: "#ef4444" }}
    >
      {isHost ? "🗑 Розпустити" : "🚪 Вийти"}
    </button>,
    slot
  );
}

function ReadyFooter({
  players,
  hostName,
  playerName,
  isHost,
  readyMap,
  onToggleReady,
  hostButtonLabel,
  onHostNext,
}) {
  const [toggling, setToggling] = useState(false);
  const otherPlayers = (players || []).filter((p) => p.name !== hostName);
  const readyCount = otherPlayers.filter((p) => Boolean(readyMap?.[p.name])).length;
  const allOthersReady = otherPlayers.length > 0 && readyCount === otherPlayers.length;
  const amIReady = Boolean(readyMap?.[playerName]);

  async function handlePlayerToggle() {
    if (toggling) return;
    setToggling(true);
    await onToggleReady(!amIReady);
    setToggling(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {otherPlayers.length > 0 && (
        <div
          style={{
            ...cardStyle,
            padding: "12px 14px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            border: allOthersReady
              ? "1px solid rgba(16,185,129,0.45)"
              : "1px solid var(--bg3)",
            background: allOthersReady
              ? "linear-gradient(135deg, rgba(16,185,129,0.1), var(--bg2))"
              : "var(--bg2)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={labelStyle}>Ознайомились</span>
            <span
              style={{
                fontSize: "0.82rem",
                fontWeight: 800,
                color: allOthersReady ? "#34d399" : "var(--accent2)",
              }}
            >
              {allOthersReady
                ? `✅ Усі готові (${readyCount}/${otherPlayers.length})`
                : `${readyCount} / ${otherPlayers.length}`}
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {otherPlayers.map((p) => {
              const ready = Boolean(readyMap?.[p.name]);
              return (
                <span
                  key={p.name}
                  style={{
                    fontSize: "0.8rem",
                    fontWeight: 600,
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: ready ? "rgba(16,185,129,0.18)" : "var(--bg3)",
                    color: ready ? "#34d399" : "var(--text2)",
                    border: ready ? "1px solid rgba(16,185,129,0.35)" : "1px solid transparent",
                  }}
                >
                  {ready ? "✓ " : "⋯ "}
                  {p.name}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {isHost ? (
        <button
          className="btn-primary"
          onClick={onHostNext}
          style={{
            minHeight: 54,
            ...(allOthersReady
              ? {
                background: "linear-gradient(135deg, #10b981, #059669)",
                boxShadow: "0 6px 20px rgba(16,185,129,0.28)",
              }
              : {}),
          }}
        >
          {hostButtonLabel}
          {allOthersReady ? " (усі готові ✓)" : ""}
        </button>
      ) : (
        <button
          className={amIReady ? "btn-secondary" : "btn-primary"}
          onClick={handlePlayerToggle}
          disabled={toggling}
          style={{
            minHeight: 52,
            ...(amIReady
              ? {
                background: "rgba(16,185,129,0.14)",
                border: "1px solid rgba(16,185,129,0.45)",
                color: "#6ee7b7",
                fontWeight: 700,
              }
              : {}),
          }}
        >
          {amIReady ? "✅ Готовий! Чекаємо ведучого..." : "✓ Далі"}
        </button>
      )}
    </div>
  );
}

// ─── ЕКРАНИ ГРИ ───────────────────────────────────────────────────────────────

const FAKE_FACT_RULES = [
  {
    icon: "🎯",
    title: "Суть гри",
    text: "На екрані з'являється реальний дикий факт із пропуском (???). Твоя мета — вигадати настільки правдоподібну або смішну брехню, щоб друзі повірили саме в неї, а самому знайти справжню відповідь.",
  },
  {
    icon: "⚙️",
    title: "Лобі та налаштування",
    items: [
      "Ведучий створює кімнату з кодом із 4 символів, а інші гравці приєднуються за цим кодом.",
      "У лобі ведучий обирає кількість раундів (5, 7 або 10), час на вигадування брехні (45, 60 або 90 с) та потрібні категорії фактів.",
    ],
  },
  {
    icon: "✍️",
    title: "1. Вигадуємо брехню",
    items: [
      "Введи свою версію пропущеного фрагмента (до 70 символів). Якщо випадково напишеш справжню відповідь — гра попередить і попросить вигадати брехню.",
      "Поки йде таймер, свою відповідь можна змінити кнопкою «✏️ Редагувати брехню». Якщо всі відповіли й ніхто не редагує — перехід відбувається автоматично через 5 секунд тиші.",
      "Немає ідей? Кнопка «🎲 Підкинути брехню» підставить варіант від гри (0 очок за ошуканих друзів, але очки за вгадану правду зберігаються).",
    ],
  },
  {
    icon: "🔍",
    title: "2. Голосування (35 с)",
    items: [
      "Усі брехні гравців і 1 справжня відповідь перемішуються в одному списку та форматуються однаково (з великої літери).",
      "Обери варіант, який вважаєш правдою. За власну брехню голосувати не можна.",
      "Якщо двоє гравців незалежно вигадали однакову брехню, вона показується одним варіантом — і бали за ошуканих отримають обидва автори.",
    ],
  },
  {
    icon: "🏆",
    title: "3. Розкриття, очки та фінал ⚡ x2",
    items: [
      "Вгадав справжній факт: +1000 очок.",
      "Кожен друг, який купився на твою брехню: +500 очок.",
      "Останній раунд — подвійні очки (⚡ x2): +2000 за правду та +1000 за кожного ошуканого!",
      "На екрані розкриття можна ставити 😂 найсмішнішій брехні друзів (іде у фінальну номінацію) та тиснути «✓ Далі», щоб показати ведучому готовність.",
      "Перемагає гравець із найбільшою кількістю очок; при рівному максимумі оголошується спільна перемога (нічия). У фіналі також роздаються 4 номінації: 🤥 Головний аферист, 🧠 Детектор брехні, 😂 Головний комік і 🤡 Довірлива душа.",
    ],
  },
];

function JoinScreen({ playerName, setPlayerName, codeInput, setCodeInput, onCreate, onJoin, error, busy }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ textAlign: "center", paddingTop: 4 }}>
        <div style={{ fontSize: "3.4rem", marginBottom: 8 }}>🧨</div>
        <h1 style={{ fontSize: "2.1rem", fontWeight: 900, margin: "0 0 6px", color: "var(--accent2)" }}>
          ФЕЙК-ФАКТ
        </h1>
        <p style={{ color: "var(--text2)", fontSize: "0.95rem", margin: 0, lineHeight: 1.45 }}>
          Вигадай правдоподібну брехню, обмани друзів і знайди справжній факт!
        </p>
      </div>

      <GameRules sections={FAKE_FACT_RULES} />

      <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 8 }}>
        <label style={labelStyle}>Твоє ім'я</label>
        <input
          placeholder="Як тебе звати?"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
          maxLength={18}
          autoComplete="off"
          style={inputStyle}
        />
      </div>

      <button
        className="btn-primary"
        onClick={onCreate}
        disabled={!playerName.trim() || busy}
        style={{ minHeight: 52 }}
      >
        {busy ? "⏳ Підключення..." : "🏠 Створити кімнату"}
      </button>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
        <span style={{ color: "var(--text2)", fontSize: "0.85rem" }}>або приєднайся за кодом</span>
        <div style={{ flex: 1, height: 1, background: "var(--bg3)" }} />
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <input
          placeholder="XXXX"
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && onJoin()}
          maxLength={4}
          autoComplete="off"
          style={{
            ...inputStyle,
            flex: 1,
            width: "auto",
            textAlign: "center",
            letterSpacing: "0.25em",
            fontWeight: 800,
            textTransform: "uppercase",
          }}
        />
        <button
          className="btn-secondary"
          onClick={onJoin}
          disabled={!playerName.trim() || codeInput.trim().length < 4 || busy}
          style={{ width: "auto", padding: "0 20px", whiteSpace: "nowrap", flexShrink: 0, minHeight: 50 }}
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

function LobbyScreen({ gameState, roomCode, playerName, isHost, onUpdateSettings, onKick, onStart }) {
  const [copied, setCopied] = useState(false);
  const players = gameState.players || [];
  const settings = gameState.settings || {
    totalRounds: 5,
    writeSeconds: 60,
    categories: CATEGORIES.map((c) => c.id),
  };
  const canStart = players.length >= MIN_PLAYERS && (settings.categories?.length || 0) > 0;

  function copyCode() {
    navigator.clipboard?.writeText(roomCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => { });
  }

  function toggleCategory(catId) {
    const cur = settings.categories || [];
    if (cur.includes(catId)) {
      if (cur.length <= 1) return;
      onUpdateSettings({ ...settings, categories: cur.filter((id) => id !== catId) });
    } else {
      onUpdateSettings({ ...settings, categories: [...cur, catId] });
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        onClick={copyCode}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && copyCode()}
        style={{
          ...cardStyle,
          textAlign: "center",
          cursor: "pointer",
          background: "linear-gradient(135deg, rgba(124,106,247,0.12), var(--bg2))",
          border: "1px solid rgba(167,139,250,0.3)",
        }}
      >
        <p style={{ color: "var(--text2)", margin: "0 0 6px", fontSize: "0.85rem" }}>
          Код кімнати — натисни, щоб скопіювати
        </p>
        <p style={{ color: "var(--accent2)", fontSize: "2.8rem", fontWeight: 900, margin: 0, letterSpacing: "0.25em", lineHeight: 1.1 }}>
          {roomCode}
        </p>
        {copied && (
          <p style={{ color: "#34d399", fontSize: "0.8rem", fontWeight: 700, margin: "6px 0 0" }}>
            ✓ Код скопійовано!
          </p>
        )}
      </div>

      {/* Гравці */}
      <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--bg3)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontWeight: 700 }}>Гравці</span>
          <span style={{ color: "var(--text2)", fontSize: "0.9rem" }}>{players.length}/{MAX_PLAYERS}</span>
        </div>
        {players.map((p, i) => (
          <div
            key={p.name}
            style={{
              padding: "12px 16px",
              borderBottom: i < players.length - 1 ? "1px solid var(--bg3)" : "none",
              display: "flex",
              alignItems: "center",
              gap: 10,
              background: p.name === playerName ? "rgba(124,106,247,0.08)" : "transparent",
            }}
          >
            <span style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--accent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.78rem", fontWeight: 800, flexShrink: 0 }}>
              {i + 1}
            </span>
            <span style={{ fontWeight: p.name === playerName ? 700 : 500, flex: 1 }}>
              {p.name}
              {p.name === gameState.host && (
                <span style={{ marginLeft: 8, fontSize: "0.72rem", padding: "2px 8px", borderRadius: 999, background: "rgba(167,139,250,0.18)", color: "var(--accent2)", fontWeight: 700 }}>
                  хост
                </span>
              )}
              {p.name === playerName && p.name !== gameState.host && (
                <span style={{ marginLeft: 8, fontSize: "0.72rem", padding: "2px 8px", borderRadius: 999, background: "var(--bg3)", color: "var(--text2)" }}>
                  ти
                </span>
              )}
            </span>
            {isHost && p.name !== gameState.host && (
              <button
                onClick={() => onKick(p.name)}
                title={`Виключити ${p.name}`}
                style={{
                  background: "rgba(239,68,68,0.12)",
                  color: "#f87171",
                  border: "1px solid rgba(239,68,68,0.25)",
                  borderRadius: 8,
                  width: 32,
                  height: 32,
                  cursor: "pointer",
                  fontWeight: 700,
                  fontFamily: "inherit",
                }}
              >
                ✕
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Налаштування хоста */}
      {isHost && (
        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <div style={{ ...labelStyle, marginBottom: 8 }}>Кількість раундів (останній — ⚡ x2)</div>
            <div style={{ display: "flex", gap: 8 }}>
              {[5, 7, 10].map((r) => {
                const active = settings.totalRounds === r;
                return (
                  <button
                    key={r}
                    onClick={() => onUpdateSettings({ ...settings, totalRounds: r })}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: "var(--radius-sm)",
                      background: active ? "var(--accent)" : "var(--bg3)",
                      border: "none",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ ...labelStyle, marginBottom: 8 }}>Час на брехню</div>
            <div style={{ display: "flex", gap: 8 }}>
              {[45, 60, 90].map((sec) => {
                const active = settings.writeSeconds === sec;
                return (
                  <button
                    key={sec}
                    onClick={() => onUpdateSettings({ ...settings, writeSeconds: sec })}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: "var(--radius-sm)",
                      background: active ? "var(--accent)" : "var(--bg3)",
                      border: "none",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    {sec} с
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ ...labelStyle, marginBottom: 8 }}>Категорії фактів</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {CATEGORIES.map((cat) => {
                const active = (settings.categories || []).includes(cat.id);
                const count = CATEGORY_COUNTS[cat.id] || 0;
                return (
                  <button
                    key={cat.id}
                    onClick={() => toggleCategory(cat.id)}
                    style={{
                      padding: "8px 12px",
                      minHeight: 40,
                      borderRadius: 999,
                      background: active ? "rgba(124,106,247,0.22)" : "var(--bg)",
                      border: active ? "1px solid var(--accent)" : "1px solid var(--bg3)",
                      color: active ? "var(--text)" : "var(--text2)",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span>{cat.emoji} {cat.name}</span>
                    <span
                      style={{
                        fontSize: "0.73rem",
                        fontWeight: 700,
                        padding: "1px 7px",
                        borderRadius: 999,
                        background: active ? "rgba(124,106,247,0.35)" : "var(--bg3)",
                        color: active ? "var(--accent2)" : "var(--text2)",
                      }}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {isHost ? (
        <button className="btn-primary" onClick={onStart} disabled={!canStart} style={{ minHeight: 54 }}>
          {canStart ? "🚀 Почати гру" : `Очікуємо гравців (мін. ${MIN_PLAYERS})`}
        </button>
      ) : (
        <div style={{ ...cardStyle, textAlign: "center" }}>
          <p style={{ color: "var(--text2)", margin: 0 }}>
            ⏳ Очікуємо, поки хост налаштує й запустить гру...
          </p>
        </div>
      )}
    </div>
  );
}

function WriteScreen({ gameState, playerName, isHost, onSubmitLie, onSetEditing, onForceAdvance }) {
  const round = gameState.round;
  const players = gameState.players || [];
  const submissions = round.submissions || {};
  const mySub = submissions[playerName];

  const [text, setText] = useState("");
  const [warn, setWarn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingLocal, setEditingLocal] = useState(false);
  const hydratedEditRoundRef = useRef("");

  // Скидаємо інпут при переході на новий раунд
  useEffect(() => {
    setText("");
    setWarn("");
    setSubmitting(false);
    setEditingLocal(false);
  }, [round.id]);

  // Якщо після перезавантаження сторінки гравець був у стані редагування — підставляємо його попередній текст один раз на раунд
  useEffect(() => {
    if (mySub?.editing && mySub?.text && hydratedEditRoundRef.current !== round.id) {
      hydratedEditRoundRef.current = round.id;
      setText(mySub.isAuto ? "" : mySub.text);
      setEditingLocal(true);
    }
  }, [round.id, mySub?.editing, mySub?.text, mySub?.isAuto]);

  const hasSavedLie = Boolean(mySub?.text);
  const isEditing = hasSavedLie && (editingLocal || Boolean(mySub?.editing));

  const readyCount = players.filter(
    (p) => Boolean(submissions[p.name]?.text) && !submissions[p.name]?.editing
  ).length;
  const allReadyForAuto = players.length > 0 && readyCount === players.length;

  async function handleSend() {
    const cleaned = cleanSubmittedText(text);
    if (!cleaned || submitting) return;
    if (isTruthMatch(cleaned, round)) {
      setWarn("😱 Ти вгадав правду! Придумай переконливу брехню, щоб заплутати друзів.");
      return;
    }
    const matchedAuto = isAutoFakeMatch(cleaned, round);
    setWarn("");
    setSubmitting(true);
    await onSubmitLie(cleaned, matchedAuto);
    setEditingLocal(false);
    setSubmitting(false);
  }

  async function handleAutoFake() {
    if (submitting) return;
    const usedNorms = new Set(
      Object.values(submissions).map((s) => normalizeText(s?.text))
    );
    const available = (round.autoFakes || []).filter((f) => !usedNorms.has(normalizeText(f)));
    const pool = available.length > 0 ? available : round.autoFakes || ["щось дуже секретне"];
    const picked = cleanSubmittedText(pool[Math.floor(Math.random() * pool.length)]);
    setWarn("");
    setSubmitting(true);
    await onSubmitLie(picked, true);
    setEditingLocal(false);
    setSubmitting(false);
  }

  function handleStartEdit() {
    if (!mySub?.text || submitting) return;
    if (round.phaseEndsAt && round.phaseEndsAt <= Date.now()) return;
    // Якщо була взята авто-підказка — не підставляємо її в інпут, щоб не можна було перезберегти за очки
    setText(mySub.isAuto ? "" : mySub.text);
    setWarn("");
    setEditingLocal(true);
    onSetEditing(true, mySub);
  }

  async function handleCancelEdit() {
    if (submitting) return;
    setWarn("");
    setEditingLocal(false);
    setSubmitting(true);
    await onSetEditing(false, mySub);
    setSubmitting(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <FactCard
        round={round}
        roundNumber={gameState.roundNumber}
        totalRounds={gameState.settings?.totalRounds || 5}
      />

      <SyncTimer endsAt={round.phaseEndsAt} totalSeconds={gameState.settings?.writeSeconds || 60} />

      {hasSavedLie && !isEditing ? (
        <div
          style={{
            ...cardStyle,
            background: "rgba(16,185,129,0.1)",
            border: "1px solid rgba(16,185,129,0.35)",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ fontSize: "1.8rem" }}>✅</div>
          <div style={{ fontWeight: 800, color: "#34d399" }}>
            {mySub.isAuto ? "Авто-брехню надіслано!" : "Твою брехню прийнято!"}
          </div>
          <div style={{ color: "var(--text)", fontStyle: "italic", fontSize: "0.98rem" }}>
            «{formatVoteOption(mySub.text)}»
          </div>
          {mySub.isAuto && (
            <div style={{ color: "var(--text2)", fontSize: "0.8rem" }}>
              За авто-підказку очки за обман не нараховуються, але ти можеш отримати +{round.isDouble ? 2000 : 1000} за правду!
            </div>
          )}
          <button
            className="btn-secondary"
            onClick={handleStartEdit}
            disabled={submitting}
            style={{ minHeight: 46, fontSize: "0.9rem", marginTop: 2 }}
          >
            {mySub.isAuto ? "✍️ Написати власну брехню" : "✏️ Редагувати брехню"}
          </button>
        </div>
      ) : (
        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={labelStyle}>
            {isEditing ? "✏️ Редагування твоєї брехні" : "Напиши переконливу або смішну брехню"}
          </label>
          <input
            placeholder="Що було на місці ???..."
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (warn) setWarn("");
            }}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            maxLength={70}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            style={inputStyle}
          />
          {warn && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "var(--radius-sm)",
                background: "rgba(245,158,11,0.15)",
                border: "1px solid rgba(245,158,11,0.4)",
                color: "#fcd34d",
                fontSize: "0.88rem",
                fontWeight: 600,
              }}
            >
              {warn}
            </div>
          )}
          <button
            className="btn-primary"
            onClick={handleSend}
            disabled={!cleanSubmittedText(text) || submitting}
            style={{ minHeight: 50 }}
          >
            {submitting
              ? "⏳ Зберігаю..."
              : isEditing
                ? "💾 Зберегти зміни"
                : "✍️ Надіслати брехню"}
          </button>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="btn-secondary"
              onClick={handleAutoFake}
              disabled={submitting}
              style={{ minHeight: 48, fontSize: "0.88rem", flex: 1 }}
            >
              🎲 Підкинути брехню (0 за обман)
            </button>
            {isEditing && (
              <button
                className="btn-secondary"
                onClick={handleCancelEdit}
                disabled={submitting}
                style={{ minHeight: 48, fontSize: "0.88rem", width: "auto", padding: "0 16px" }}
              >
                Скасувати
              </button>
            )}
          </div>
        </div>
      )}

      {/* Статус гравців */}
      <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={labelStyle}>Готовність</span>
          <span style={{ fontWeight: 700, fontSize: "0.9rem", color: allReadyForAuto ? "#34d399" : "var(--accent2)" }}>
            {readyCount} / {players.length}
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {players.map((p) => {
            const sub = submissions[p.name];
            const pEditing = Boolean(sub?.text && sub?.editing);
            const done = Boolean(sub?.text && !sub?.editing);
            return (
              <span
                key={p.name}
                style={{
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  padding: "5px 10px",
                  borderRadius: 999,
                  background: done
                    ? "rgba(16,185,129,0.16)"
                    : pEditing
                      ? "rgba(245,158,11,0.16)"
                      : "var(--bg3)",
                  color: done ? "#34d399" : pEditing ? "#fcd34d" : "var(--text2)",
                  border: done
                    ? "1px solid rgba(16,185,129,0.35)"
                    : pEditing
                      ? "1px solid rgba(245,158,11,0.35)"
                      : "1px solid transparent",
                }}
              >
                {done ? "✓ " : pEditing ? "✏️ " : "⋯ "}
                {p.name}
              </span>
            );
          })}
        </div>
        {allReadyForAuto && (
          <div style={{ fontSize: "0.82rem", color: "#6ee7b7", fontWeight: 600, textAlign: "center", paddingTop: 2 }}>
            ⏳ Усі відповіли! Автоперехід за 5 с...
          </div>
        )}
      </div>

      {isHost && (
        <button className="btn-secondary" onClick={onForceAdvance} style={{ minHeight: 48 }}>
          Перейти до голосування зараз →
        </button>
      )}
    </div>
  );
}

function VoteScreen({ gameState, playerName, isHost, onVote, onForceAdvance }) {
  const round = gameState.round;
  const players = gameState.players || [];
  const options = round.options || [];
  const votes = round.votes || {};
  const myVote = votes[playerName];
  const votesCount = players.filter((p) => Boolean(votes[p.name])).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <FactCard
        round={round}
        roundNumber={gameState.roundNumber}
        totalRounds={gameState.settings?.totalRounds || 5}
      />

      <SyncTimer endsAt={round.phaseEndsAt} totalSeconds={VOTE_SECONDS} />

      <div style={{ textAlign: "center" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: "1.2rem", fontWeight: 800 }}>
          🔍 Знайди справжній факт!
        </h2>
        <p style={{ margin: 0, color: "var(--text2)", fontSize: "0.88rem" }}>
          Серед цих варіантів лише 1 правда — решта вигадані друзями.
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {options.map((opt) => {
          const isMine = (opt.authors || []).includes(playerName);
          const isSelected = myVote === opt.id;
          return (
            <button
              key={opt.id}
              onClick={() => !isMine && onVote(opt.id)}
              disabled={isMine}
              style={{
                width: "100%",
                minHeight: 54,
                padding: "14px 16px",
                borderRadius: "var(--radius)",
                background: isSelected
                  ? "linear-gradient(135deg, var(--accent), #6366f1)"
                  : "var(--bg2)",
                border: isSelected
                  ? "1px solid var(--accent2)"
                  : isMine
                    ? "1px dashed rgba(167,139,250,0.35)"
                    : "1px solid var(--bg3)",
                color: isSelected ? "#fff" : isMine ? "var(--text2)" : "var(--text)",
                fontSize: "1rem",
                fontWeight: isSelected ? 700 : 600,
                textAlign: "left",
                cursor: isMine ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                opacity: isMine ? 0.65 : 1,
                fontFamily: "inherit",
              }}
            >
              <span style={{ lineHeight: 1.35 }}>{formatVoteOption(opt.text)}</span>
              {isMine && (
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    padding: "3px 8px",
                    borderRadius: 999,
                    background: "var(--bg3)",
                    color: "var(--accent2)",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  Твоя брехня
                </span>
              )}
              {isSelected && !isMine && (
                <span style={{ fontSize: "1.1rem", flexShrink: 0 }}>✓</span>
              )}
            </button>
          );
        })}
      </div>

      <div style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.9rem", fontWeight: 600 }}>
        Проголосували: {votesCount} / {players.length}
      </div>

      {isHost && (
        <button className="btn-secondary" onClick={onForceAdvance} style={{ minHeight: 48 }}>
          Розкрити правду зараз →
        </button>
      )}
    </div>
  );
}

function RevealScreen({ gameState, playerName, isHost, onToggleLike, onToggleReady, onNext }) {
  const round = gameState.round;
  const options = round.options || [];
  const votes = round.votes || {};
  const likes = round.likes || {};
  const delta = round.roundDelta || {};
  const mult = round.isDouble ? 2 : 1;

  const truthOpt = options.find((o) => o.isTruth);
  const lieOpts = options.filter((o) => !o.isTruth);

  const truthVoters = Object.entries(votes)
    .filter(([, optId]) => optId === "truth")
    .map(([name]) => name);

  const myLike = likes[playerName];
  const myDelta = delta[playerName];
  const isLastRound = gameState.roundNumber >= (gameState.settings?.totalRounds || 5);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Розкритий факт із правдою */}
      <FactCard
        round={round}
        roundNumber={gameState.roundNumber}
        totalRounds={gameState.settings?.totalRounds || 5}
        revealedAnswer={round.answer}
      />

      {/* Картка ПРАВДИ */}
      <div
        style={{
          ...cardStyle,
          background: "linear-gradient(135deg, rgba(16,185,129,0.16), rgba(5,150,105,0.08))",
          border: "1px solid rgba(16,185,129,0.45)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: "0.78rem", fontWeight: 800, color: "#34d399", textTransform: "uppercase", letterSpacing: "0.08em" }}>
            ✅ Справжня відповідь
          </span>
          <span style={{ fontSize: "0.8rem", fontWeight: 800, color: "#34d399" }}>
            +{1000 * mult}
          </span>
        </div>
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text)" }}>
          {formatVoteOption(truthOpt?.text || round.answer)}
        </div>
        {round.note && (
          <p style={{ margin: 0, fontSize: "0.9rem", lineHeight: 1.5, color: "var(--text2)" }}>
            💡 {round.note}
          </p>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
          {truthVoters.length > 0 ? (
            truthVoters.map((v) => (
              <span
                key={v}
                style={{
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(16,185,129,0.22)",
                  color: "#6ee7b7",
                }}
              >
                🎯 {v}
              </span>
            ))
          ) : (
            <span style={{ fontSize: "0.85rem", color: "var(--text2)", fontStyle: "italic" }}>
              Ніхто не вгадав правду!
            </span>
          )}
        </div>
      </div>

      {/* Твій підсумок за раунд */}
      {myDelta && (
        <div
          style={{
            ...cardStyle,
            padding: "12px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            background: myDelta.total > 0 ? "rgba(124,106,247,0.14)" : "var(--bg2)",
            border: myDelta.total > 0 ? "1px solid rgba(167,139,250,0.4)" : "1px solid var(--bg3)",
          }}
        >
          <span style={{ fontWeight: 700, fontSize: "0.95rem" }}>Твій результат раунду</span>
          <span style={{ fontWeight: 900, fontSize: "1.15rem", color: myDelta.total > 0 ? "var(--accent2)" : "var(--text2)" }}>
            +{myDelta.total}
          </span>
        </div>
      )}

      {/* Картки брехень гравців + лайки 😂 */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ ...labelStyle, paddingLeft: 2 }}>
          🤥 Брехні раунду — став 😂 найсмішнішій!
        </div>
        {lieOpts.map((opt) => {
          const fooled = Object.entries(votes)
            .filter(([, id]) => id === opt.id)
            .map(([name]) => name);
          const likeCount = Object.values(likes).filter((id) => id === opt.id).length;
          const isMine = (opt.authors || []).includes(playerName);
          const isLikedByMe = myLike === opt.id;
          const autoSet = new Set(opt.autoAuthors || []);
          const allAuto = opt.isSystem || (opt.authors?.length > 0 && opt.authors.every((a) => autoSet.has(a)));

          return (
            <div
              key={opt.id}
              style={{
                ...cardStyle,
                padding: "14px 16px",
                border: fooled.length > 0 ? "1px solid rgba(249,115,22,0.4)" : "1px solid var(--bg3)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: "1rem", color: "var(--text)", lineHeight: 1.35 }}>
                    «{formatVoteOption(opt.text)}»
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--text2)", marginTop: 4 }}>
                    {opt.isSystem
                      ? "🤖 Підкинуто грою"
                      : `✍️ ${opt.authors.join(" та ")}${allAuto ? " (авто-підказка)" : ""}`}
                  </div>
                </div>

                {!opt.isSystem && !isMine && (
                  <button
                    onClick={() => onToggleLike(opt.id)}
                    style={{
                      minHeight: 40,
                      padding: "6px 12px",
                      borderRadius: 999,
                      background: isLikedByMe ? "rgba(251,191,36,0.22)" : "var(--bg3)",
                      border: isLikedByMe ? "1px solid #fbbf24" : "1px solid transparent",
                      color: isLikedByMe ? "#fde68a" : "var(--text2)",
                      fontWeight: 700,
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      fontFamily: "inherit",
                      flexShrink: 0,
                    }}
                  >
                    😂 {likeCount > 0 ? likeCount : ""}
                  </button>
                )}
                {(opt.isSystem || isMine) && likeCount > 0 && (
                  <span style={{ fontSize: "0.85rem", color: "#fde68a", fontWeight: 700, padding: "6px 8px" }}>
                    😂 {likeCount}
                  </span>
                )}
              </div>

              {fooled.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  {fooled.map((f) => (
                    <span
                      key={f}
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        padding: "3px 9px",
                        borderRadius: 999,
                        background: "rgba(249,115,22,0.18)",
                        color: "#fdba74",
                      }}
                    >
                      🤡 Купився: {f}
                    </span>
                  ))}
                  {!allAuto && (
                    <span style={{ fontSize: "0.8rem", fontWeight: 800, color: "#fb923c", marginLeft: "auto" }}>
                      +{fooled.length * 500 * mult}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ReadyFooter
        players={gameState.players}
        hostName={gameState.host}
        playerName={playerName}
        isHost={isHost}
        readyMap={round.revealReady}
        onToggleReady={onToggleReady}
        hostButtonLabel={isLastRound ? "🏆 До фінального п'єдесталу →" : "📊 Таблиця лідерів →"}
        onHostNext={onNext}
      />
    </div>
  );
}

function ScoreboardScreen({ gameState, playerName, isHost, onToggleReady, onNextRound }) {
  const sorted = [...(gameState.players || [])].sort((a, b) => (b.score || 0) - (a.score || 0));
  const delta = gameState.round?.roundDelta || {};
  const totalRounds = gameState.settings?.totalRounds || 5;
  const nextIsFinal = gameState.roundNumber + 1 === totalRounds;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: "2.4rem", marginBottom: 4 }}>📊</div>
        <h2 style={{ margin: "0 0 4px", fontSize: "1.5rem", fontWeight: 900 }}>Таблиця лідерів</h2>
        <p style={{ margin: 0, color: "var(--text2)", fontSize: "0.9rem" }}>
          Після раунду {gameState.roundNumber} з {totalRounds}
        </p>
      </div>

      <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
        {sorted.map((p, i) => {
          const gained = delta[p.name]?.total || 0;
          const rank = sorted.findIndex((x) => (x.score || 0) === (p.score || 0)) + 1;
          const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `${rank}.`;
          return (
            <div
              key={p.name}
              style={{
                padding: "14px 16px",
                borderBottom: i < sorted.length - 1 ? "1px solid var(--bg3)" : "none",
                display: "flex",
                alignItems: "center",
                gap: 12,
                background: p.name === playerName ? "rgba(124,106,247,0.1)" : "transparent",
              }}
            >
              <span style={{ fontSize: rank <= 3 ? "1.3rem" : "0.95rem", fontWeight: 800, width: 28, textAlign: "center", color: "var(--text2)" }}>
                {medal}
              </span>
              <span style={{ flex: 1, fontWeight: p.name === playerName ? 800 : 600 }}>
                {p.name}
              </span>
              {gained > 0 && (
                <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#34d399" }}>
                  +{gained}
                </span>
              )}
              <span style={{ fontWeight: 900, fontSize: "1.05rem", color: "var(--accent2)", minWidth: 56, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                {p.score || 0}
              </span>
            </div>
          );
        })}
      </div>

      {nextIsFinal && (
        <div
          style={{
            ...cardStyle,
            textAlign: "center",
            background: "linear-gradient(135deg, rgba(245,158,11,0.16), rgba(239,68,68,0.1))",
            border: "1px solid rgba(245,158,11,0.4)",
          }}
        >
          <div style={{ fontWeight: 900, fontSize: "1.05rem", color: "#fbbf24" }}>
            ⚡ НАСТУПНИЙ РАУНД — ФІНАЛЬНИЙ (ОЧКИ x2)!
          </div>
          <div style={{ color: "var(--text2)", fontSize: "0.85rem", marginTop: 4 }}>
            Правда: +2000 · Ошуканий друг: +1000
          </div>
        </div>
      )}

      <ReadyFooter
        players={gameState.players}
        hostName={gameState.host}
        playerName={playerName}
        isHost={isHost}
        readyMap={gameState.round?.scoreboardReady}
        onToggleReady={onToggleReady}
        hostButtonLabel={nextIsFinal ? "⚡ Почати фінальний раунд →" : `Раунд ${gameState.roundNumber + 1} →`}
        onHostNext={onNextRound}
      />
    </div>
  );
}

function FinalScreen({ gameState, playerName, isHost, onRestart }) {
  const players = gameState.players || [];
  const sorted = [...players].sort((a, b) => (b.score || 0) - (a.score || 0));
  const topScore = sorted[0]?.score || 0;
  const winners = sorted.filter((p) => (p.score || 0) === topScore);
  const isTie = winners.length > 1;

  function topBy(key) {
    const maxVal = Math.max(0, ...players.map((p) => p[key] || 0));
    if (maxVal <= 0) return null;
    const leaders = players.filter((p) => (p[key] || 0) === maxVal);
    return { names: leaders.map((p) => p.name).join(", "), value: maxVal };
  }

  const awards = [
    { icon: "🤥", title: "Головний аферист", data: topBy("fooledCount"), stat: (v) => `обдурив друзів ${v} раз(ів)` },
    { icon: "🧠", title: "Детектор брехні", data: topBy("truthsFound"), stat: (v) => `вгадав правду ${v} раз(ів)` },
    { icon: "😂", title: "Головний комік", data: topBy("likesReceived"), stat: (v) => `зібрав ${v} лайк(ів) за гумор` },
    { icon: "🤡", title: "Довірлива душа", data: topBy("timesFooled"), stat: (v) => `купився на брехню ${v} раз(ів)` },
  ].filter((a) => a.data);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div
        style={{
          ...cardStyle,
          textAlign: "center",
          padding: "28px 20px",
          background: "linear-gradient(135deg, rgba(124,106,247,0.22), rgba(245,158,11,0.12))",
          border: "1px solid rgba(167,139,250,0.45)",
        }}
      >
        <div style={{ fontSize: "3.5rem", marginBottom: 8 }}>{isTie ? "🤝" : "🏆"}</div>
        <div style={{ ...labelStyle, color: "#fbbf24", marginBottom: 6 }}>
          {isTie ? "Нічия! Переможці гри" : "Переможець гри"}
        </div>
        <h2 style={{ margin: "0 0 6px", fontSize: isTie ? "1.6rem" : "1.9rem", fontWeight: 900, lineHeight: 1.25 }}>
          {winners.length > 0 ? winners.map((w) => w.name).join(" та ") : "—"}
        </h2>
        <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--accent2)" }}>
          {topScore} очок
        </div>
      </div>

      {/* Повна таблиця */}
      <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
        {sorted.map((p, i) => {
          const rank = sorted.findIndex((x) => (x.score || 0) === (p.score || 0)) + 1;
          const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `${rank}.`;
          return (
            <div
              key={p.name}
              style={{
                padding: "13px 16px",
                borderBottom: i < sorted.length - 1 ? "1px solid var(--bg3)" : "none",
                display: "flex",
                alignItems: "center",
                gap: 12,
                background: p.name === playerName ? "rgba(124,106,247,0.1)" : "transparent",
              }}
            >
              <span style={{ fontSize: rank <= 3 ? "1.3rem" : "0.95rem", fontWeight: 800, width: 28, textAlign: "center", color: "var(--text2)" }}>
                {medal}
              </span>
              <span style={{ flex: 1, fontWeight: p.name === playerName ? 800 : 600 }}>{p.name}</span>
              <span style={{ fontWeight: 900, color: "var(--accent2)", fontVariantNumeric: "tabular-nums" }}>
                {p.score || 0}
              </span>
            </div>
          );
        })}
      </div>

      {/* Номінації */}
      {awards.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {awards.map((a) => (
            <div key={a.title} style={{ ...cardStyle, padding: 14, display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ fontSize: "1.5rem" }}>{a.icon}</div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", color: "var(--accent2)", letterSpacing: "0.05em" }}>
                {a.title}
              </div>
              <div style={{ fontWeight: 800, fontSize: "1rem" }}>{a.data.names}</div>
              <div style={{ fontSize: "0.78rem", color: "var(--text2)", lineHeight: 1.3 }}>{a.stat(a.data.value)}</div>
            </div>
          ))}
        </div>
      )}

      {isHost ? (
        <button className="btn-primary" onClick={onRestart} style={{ minHeight: 54 }}>
          🔄 Грати ще раз
        </button>
      ) : (
        <p style={{ textAlign: "center", color: "var(--text2)", fontSize: "0.9rem", margin: 0 }}>
          Очікуємо, чи запустить хост нову партію...
        </p>
      )}
    </div>
  );
}

// ─── ГОЛОВНИЙ КОМПОНЕНТ ───────────────────────────────────────────────────────

export default function FakeFactGame() {
  const [savedSession] = useState(() => loadRoomSession(GAME_SLUG));
  const [roomCode, setRoomCode] = useState(() => savedSession?.roomCode || "");
  const [codeInput, setCodeInput] = useState("");
  const [playerName, setPlayerName] = useState(() => savedSession?.playerName || "");
  const [gameState, setGameState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [connStatus, setConnStatus] = useState(() =>
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "connected"
  );
  const [reconnectTick, setReconnectTick] = useState(0);

  const hiddenAtRef = useRef(null);
  const connStatusRef = useRef(connStatus);
  const transitionLockRef = useRef("");

  useEffect(() => {
    connStatusRef.current = connStatus;
  }, [connStatus]);

  const isHost = Boolean(gameState && gameState.host === playerName);

  const resetLocalRoom = useCallback((message = "") => {
    clearRoomSession(GAME_SLUG);
    setRoomCode("");
    setGameState(null);
    setConnStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "connected");
    setError(message);
  }, []);

  const syncRoom = useCallback(async () => {
    if (!roomCode) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setConnStatus("offline");
      return;
    }

    try {
      const { data, error: fetchError } = await supabase
        .from("rooms")
        .select("state")
        .eq("code", roomCode)
        .eq("game", GAME_SLUG)
        .single();

      if (fetchError) {
        if (fetchError.code === "PGRST116") {
          resetLocalRoom("Кімнату закрито або час очікування вийшов.");
        } else {
          setConnStatus("reconnecting");
        }
        return;
      }

      if (!data?.state || data.state.phase === "deleted") {
        resetLocalRoom("Хост розпустив кімнату.");
        return;
      }

      if (!data.state.players?.some((p) => p.name === playerName)) {
        resetLocalRoom("Тебе немає у списку гравців цієї кімнати.");
        return;
      }

      setGameState(data.state);
      setConnStatus("connected");
    } catch {
      setConnStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");
    }
  }, [roomCode, playerName, resetLocalRoom]);

  const forceReconnect = useCallback(() => {
    setConnStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");
    syncRoom();
    setReconnectTick((t) => t + 1);
  }, [syncRoom]);

  // Збереження сесії в localStorage + cookie
  useEffect(() => {
    if (roomCode && playerName) {
      saveRoomSession(GAME_SLUG, { roomCode, playerName });
    }
  }, [roomCode, playerName]);

  // ── 1. Підписка на Realtime з автоперепідключенням ─────────────────────────
  useEffect(() => {
    if (!roomCode) return;

    let isActive = true;
    let retryTimer = null;

    syncRoom();

    const channel = supabase
      .channel(`${GAME_SLUG}:${roomCode}:${reconnectTick}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `code=eq.${roomCode}` },
        (payload) => {
          if (!isActive) return;

          if (
            payload.eventType === "DELETE" ||
            (payload.eventType === "UPDATE" && payload.new?.state?.phase === "deleted")
          ) {
            resetLocalRoom("Хост розпустив кімнату.");
            return;
          }

          if (payload.eventType === "UPDATE" && payload.new?.state) {
            const nextState = payload.new.state;
            if (!nextState.players?.some((p) => p.name === playerName)) {
              resetLocalRoom("Тебе видалено з кімнати.");
              return;
            }
            setGameState(nextState);
            setConnStatus("connected");
          }
        }
      )
      .subscribe((status) => {
        if (!isActive) return;
        if (status === "SUBSCRIBED") {
          setConnStatus("connected");
          syncRoom();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");
          if (typeof navigator === "undefined" || navigator.onLine) {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              if (isActive) setReconnectTick((t) => t + 1);
            }, 3000);
          }
        }
      });

    return () => {
      isActive = false;
      clearTimeout(retryTimer);
      supabase.removeChannel(channel);
    };
  }, [roomCode, playerName, reconnectTick, syncRoom, resetLocalRoom]);

  // ── 2. Стійкість на смартфонах (згортання, блокування, мережа, iOS bfcache) ─
  useEffect(() => {
    if (!roomCode) return;

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        return;
      }
      const awayMs = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      hiddenAtRef.current = null;
      syncRoom();
      if (awayMs > 15000 || connStatusRef.current !== "connected") {
        setReconnectTick((t) => t + 1);
      }
    };

    const handleOnline = () => {
      setConnStatus("reconnecting");
      syncRoom();
      setReconnectTick((t) => t + 1);
    };

    const handleOffline = () => setConnStatus("offline");

    const handlePageShow = (event) => {
      if (event.persisted) {
        syncRoom();
        setReconnectTick((t) => t + 1);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [roomCode, syncRoom]);

  // ── 3. Резервний polling, поки WebSocket перепідключається ─────────────────
  useEffect(() => {
    if (!roomCode || connStatus === "connected") return;
    const pollId = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) syncRoom();
    }, 5000);
    return () => clearInterval(pollId);
  }, [roomCode, connStatus, syncRoom]);

  // ── 4. Автовидалення неактивного лобі за серверним часом (хост) ────────────
  useEffect(() => {
    if (!isHost || !roomCode || gameState?.phase !== "lobby") return;
    const expiresAt = gameState.lobbyExpiresAt || Date.now() + LOBBY_TTL_MS;
    const remainingMs = Math.max(0, expiresAt - Date.now());
    const timerId = setTimeout(() => {
      supabase.from("rooms").delete().eq("code", roomCode).then(() => {
        resetLocalRoom("Час очікування в лобі вийшов (10 хв). Кімнату видалено.");
      });
    }, remainingMs);
    return () => clearTimeout(timerId);
  }, [isHost, roomCode, gameState?.phase, gameState?.lobbyExpiresAt, resetLocalRoom]);

  // ── 5. Heartbeat хоста (підтримка updated_at для довгих партій) ────────────
  useEffect(() => {
    if (!isHost || !roomCode) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        supabase.from("rooms").update({ updated_at: new Date().toISOString() }).eq("code", roomCode).then(() => { });
      }
    }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [isHost, roomCode]);

  // ── 6. Автозавершення гри, якщо всі гравці вийшли і лишився ≤ 1 ───────────
  useEffect(() => {
    if (!roomCode || !gameState || gameState.phase === "lobby") return;
    if (Array.isArray(gameState.players) && gameState.players.length <= 1) {
      if (isHost) {
        supabase
          .from("rooms")
          .update({ state: { phase: "deleted" } })
          .eq("code", roomCode)
          .then(() => supabase.from("rooms").delete().eq("code", roomCode));
      }
      resetLocalRoom("Всі гравці вийшли. Гру завершено.");
    }
  }, [roomCode, gameState, isHost, resetLocalRoom]);

  // ── Оновлення стану (хост) ─────────────────────────────────────────────────
  const updateRoom = useCallback(
    async (newState) => {
      if (!roomCode) return false;
      try {
        const { error: updateErr } = await supabase
          .from("rooms")
          .update({ state: newState, updated_at: new Date().toISOString() })
          .eq("code", roomCode);
        if (updateErr) {
          setConnStatus("reconnecting");
          return false;
        }
        return true;
      } catch {
        setConnStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");
        return false;
      }
    },
    [roomCode]
  );

  // ── Стійкий merge дій гравців (захист від паралельних кліків у JSONB) ─────
  const patchRoundField = useCallback(
    async (field, key, value, expectedPhase, expectedRoundId) => {
      if (!roomCode) return false;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const { data, error: readErr } = await supabase
            .from("rooms")
            .select("state")
            .eq("code", roomCode)
            .eq("game", GAME_SLUG)
            .single();

          if (readErr || !data?.state) return false;
          const cur = data.state;
          if (cur.phase !== expectedPhase || cur.round?.id !== expectedRoundId) {
            return false;
          }

          const merged = {
            ...cur,
            round: {
              ...cur.round,
              [field]: {
                ...(cur.round[field] || {}),
                [key]: value,
              },
            },
          };

          const { error: writeErr } = await supabase
            .from("rooms")
            .update({ state: merged, updated_at: new Date().toISOString() })
            .eq("code", roomCode);

          if (writeErr) continue;
          setGameState(merged);

          // Коротка перевірка через 320 мс, чи не перезаписав нас паралельний запит сусіда
          await new Promise((r) => setTimeout(r, 320));
          const { data: checkData } = await supabase
            .from("rooms")
            .select("state")
            .eq("code", roomCode)
            .eq("game", GAME_SLUG)
            .single();

          if (
            !checkData?.state ||
            checkData.state.phase !== expectedPhase ||
            checkData.state.round?.id !== expectedRoundId
          ) {
            return true;
          }

          const savedVal = checkData.state.round?.[field]?.[key];
          if (JSON.stringify(savedVal) === JSON.stringify(value)) {
            return true;
          }
        } catch {
          setConnStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");
          return false;
        }
      }
      return false;
    },
    [roomCode]
  );

  // ── Переходи фаз (тільки хост) ─────────────────────────────────────────────
  const advanceWriteToVote = useCallback(async () => {
    if (!isHost || !roomCode) return;
    const { data } = await supabase
      .from("rooms")
      .select("state")
      .eq("code", roomCode)
      .eq("game", GAME_SLUG)
      .single();
    if (!data?.state || data.state.phase !== "write" || !data.state.round) return;

    const cur = data.state;
    const lockKey = `${cur.round.id}:write`;
    if (transitionLockRef.current === lockKey) return;
    transitionLockRef.current = lockKey;

    const options = buildVoteOptions(cur.round);
    await updateRoom({
      ...cur,
      phase: "vote",
      round: {
        ...cur.round,
        options,
        votes: {},
        likes: {},
        phaseEndsAt: Date.now() + VOTE_SECONDS * 1000,
      },
    });
  }, [isHost, roomCode, updateRoom]);

  const advanceVoteToReveal = useCallback(async () => {
    if (!isHost || !roomCode) return;
    const { data } = await supabase
      .from("rooms")
      .select("state")
      .eq("code", roomCode)
      .eq("game", GAME_SLUG)
      .single();
    if (!data?.state || data.state.phase !== "vote" || !data.state.round) return;

    const cur = data.state;
    const lockKey = `${cur.round.id}:vote`;
    if (transitionLockRef.current === lockKey) return;
    transitionLockRef.current = lockKey;

    const { updatedPlayers, roundDelta } = computeRoundResults(cur);
    await updateRoom({
      ...cur,
      phase: "reveal",
      players: updatedPlayers,
      round: {
        ...cur.round,
        roundDelta,
        phaseEndsAt: null,
      },
    });
  }, [isHost, roomCode, updateRoom]);

  // Авто-перехід write → vote по завершенню головного таймера (жорстка межа часу)
  useEffect(() => {
    if (!isHost || gameState?.phase !== "write" || !gameState?.round?.phaseEndsAt) return;
    const remaining = Math.max(0, gameState.round.phaseEndsAt - Date.now());
    const t = setTimeout(() => {
      advanceWriteToVote();
    }, remaining + 250);
    return () => clearTimeout(t);
  }, [isHost, gameState?.phase, gameState?.round?.id, gameState?.round?.phaseEndsAt, advanceWriteToVote]);

  // Авто-перехід write → vote після 5 секунд тиші, коли всі відповіли і ніхто не редагує (не пізніше основного таймера)
  const writeSubmissionsSig =
    gameState?.phase === "write" ? JSON.stringify(gameState?.round?.submissions || {}) : "";
  const allWriteReady =
    gameState?.phase === "write" &&
    Array.isArray(gameState?.players) &&
    gameState.players.length > 0 &&
    gameState.players.every((p) => {
      const sub = gameState.round?.submissions?.[p.name];
      return Boolean(sub?.text) && !sub?.editing;
    });

  useEffect(() => {
    if (!isHost || gameState?.phase !== "write" || !allWriteReady) return;
    const phaseEndsAt = gameState.round?.phaseEndsAt;
    const remainingMain = phaseEndsAt ? Math.max(0, phaseEndsAt - Date.now()) : 5000;
    const delayMs = Math.min(5000, remainingMain);
    const t = setTimeout(() => {
      advanceWriteToVote();
    }, delayMs);
    return () => clearTimeout(t);
  }, [
    isHost,
    gameState?.phase,
    gameState?.round?.id,
    gameState?.round?.phaseEndsAt,
    allWriteReady,
    writeSubmissionsSig,
    advanceWriteToVote,
  ]);

  // Авто-перехід vote → reveal, коли всі проголосували або вийшов таймер
  useEffect(() => {
    if (!isHost || !gameState || gameState.phase !== "vote" || !gameState.round) return;
    const players = gameState.players || [];
    const votes = gameState.round.votes || {};
    const allVoted = players.length > 0 && players.every((p) => Boolean(votes[p.name]));

    if (allVoted) {
      const t = setTimeout(() => {
        advanceVoteToReveal();
      }, 500);
      return () => clearTimeout(t);
    }

    if (gameState.round.phaseEndsAt) {
      const remaining = Math.max(0, gameState.round.phaseEndsAt - Date.now());
      const t = setTimeout(() => {
        advanceVoteToReveal();
      }, remaining + 300);
      return () => clearTimeout(t);
    }
  }, [isHost, gameState, advanceVoteToReveal]);

  // ── Керування кімнатою ─────────────────────────────────────────────────────

  async function createRoom() {
    const name = playerName.trim();
    if (!name || busy) return;
    setError("");
    setBusy(true);
    cleanupStaleRooms(supabase, GAME_SLUG);

    const code = generateCode();
    const initialState = {
      phase: "lobby",
      host: name,
      players: [createFreshPlayer(name)],
      settings: {
        totalRounds: 5,
        writeSeconds: 60,
        voteSeconds: VOTE_SECONDS,
        categories: CATEGORIES.map((c) => c.id),
      },
      usedFactIds: [],
      roundNumber: 0,
      round: null,
      lobbyExpiresAt: Date.now() + LOBBY_TTL_MS,
    };

    try {
      const { error: insertError } = await supabase
        .from("rooms")
        .insert({ code, game: GAME_SLUG, state: initialState });
      if (insertError) {
        setError("Помилка створення кімнати. Спробуй ще раз.");
        setBusy(false);
        return;
      }

      saveRoomSession(GAME_SLUG, { roomCode: code, playerName: name });
      setPlayerName(name);
      setRoomCode(code);
      setGameState(initialState);
      setConnStatus("connected");
    } catch {
      setError("Немає з'єднання з сервером.");
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom() {
    const name = playerName.trim();
    const code = codeInput.trim().toUpperCase();
    if (!name || code.length < 4 || busy) return;
    setError("");
    setBusy(true);

    try {
      const { data, error: selectErr } = await supabase
        .from("rooms")
        .select("state")
        .eq("code", code)
        .eq("game", GAME_SLUG)
        .single();

      if (selectErr || !data?.state || data.state.phase === "deleted") {
        setError("Кімнату не знайдено.");
        setBusy(false);
        return;
      }
      if (data.state.phase !== "lobby") {
        setError("Гра вже почалася.");
        setBusy(false);
        return;
      }
      if (data.state.players.some((p) => p.name === name)) {
        setError(`Ім'я "${name}" вже зайняте.`);
        setBusy(false);
        return;
      }
      if (data.state.players.length >= MAX_PLAYERS) {
        setError(`Кімната заповнена (макс. ${MAX_PLAYERS}).`);
        setBusy(false);
        return;
      }

      const newState = {
        ...data.state,
        players: [...data.state.players, createFreshPlayer(name)],
      };
      const { error: updateErr } = await supabase
        .from("rooms")
        .update({ state: newState, updated_at: new Date().toISOString() })
        .eq("code", code);

      if (updateErr) {
        setError("Не вдалося приєднатись. Спробуй ще раз.");
        setBusy(false);
        return;
      }

      saveRoomSession(GAME_SLUG, { roomCode: code, playerName: name });
      setPlayerName(name);
      setRoomCode(code);
      setGameState(newState);
      setConnStatus("connected");
    } catch {
      setError("Немає з'єднання з сервером.");
    } finally {
      setBusy(false);
    }
  }

  async function leaveRoom() {
    if (!roomCode) return;
    const codeToLeave = roomCode;
    const stateSnapshot = gameState;
    const hostLeaving = isHost;
    const leavingName = playerName;

    resetLocalRoom();

    try {
      if (hostLeaving) {
        await supabase.from("rooms").update({ state: { phase: "deleted" } }).eq("code", codeToLeave);
        await supabase.from("rooms").delete().eq("code", codeToLeave);
      } else if (stateSnapshot?.players) {
        const remaining = stateSnapshot.players.filter((p) => p.name !== leavingName);
        const nextRound = stateSnapshot.round
          ? {
            ...stateSnapshot.round,
            submissions: Object.fromEntries(
              Object.entries(stateSnapshot.round.submissions || {}).filter(([k]) => k !== leavingName)
            ),
            votes: Object.fromEntries(
              Object.entries(stateSnapshot.round.votes || {}).filter(([k]) => k !== leavingName)
            ),
            likes: Object.fromEntries(
              Object.entries(stateSnapshot.round.likes || {}).filter(([k]) => k !== leavingName)
            ),
            revealReady: Object.fromEntries(
              Object.entries(stateSnapshot.round.revealReady || {}).filter(([k]) => k !== leavingName)
            ),
            scoreboardReady: Object.fromEntries(
              Object.entries(stateSnapshot.round.scoreboardReady || {}).filter(([k]) => k !== leavingName)
            ),
          }
          : null;

        await supabase
          .from("rooms")
          .update({
            state: { ...stateSnapshot, players: remaining, round: nextRound },
            updated_at: new Date().toISOString(),
          })
          .eq("code", codeToLeave);
      }
    } catch {
      // Локальну сесію вже очищено
    }
  }

  // ── Дії хоста в грі ────────────────────────────────────────────────────────

  function startNewRound(baseState, nextRoundNum) {
    const settings = baseState.settings || {
      totalRounds: 5,
      writeSeconds: 60,
      categories: CATEGORIES.map((c) => c.id),
    };
    const { fact, nextUsed } = pickFactForRound(settings.categories, baseState.usedFactIds);
    const isDouble = nextRoundNum === settings.totalRounds;

    transitionLockRef.current = "";
    updateRoom({
      ...baseState,
      phase: "write",
      usedFactIds: nextUsed,
      roundNumber: nextRoundNum,
      round: {
        id: `r${nextRoundNum}_${Date.now()}`,
        factId: fact.id,
        category: fact.category,
        text: fact.text,
        answer: fact.answer,
        aliases: fact.aliases || [],
        autoFakes: fact.autoFakes || [],
        note: fact.note || "",
        isDouble,
        phaseEndsAt: Date.now() + (settings.writeSeconds || 60) * 1000,
        submissions: {},
        options: [],
        votes: {},
        likes: {},
        revealReady: {},
        scoreboardReady: {},
        roundDelta: {},
      },
    });
  }

  function handleStartGame() {
    if (!gameState || gameState.players.length < MIN_PLAYERS) return;
    const resetPlayers = gameState.players.map((p) => createFreshPlayer(p.name));
    startNewRound({ ...gameState, players: resetPlayers }, 1);
  }

  function handleKickPlayer(targetName) {
    if (!isHost || !gameState || gameState.phase !== "lobby") return;
    const remaining = gameState.players.filter((p) => p.name !== targetName);
    updateRoom({ ...gameState, players: remaining });
  }

  async function handleRevealNext() {
    if (!isHost || !roomCode) return;
    // Читаємо свіжий стан, щоб врахувати всі останні лайки 😂 перед переходом
    const { data } = await supabase
      .from("rooms")
      .select("state")
      .eq("code", roomCode)
      .eq("game", GAME_SLUG)
      .single();
    const cur = data?.state || gameState;
    if (!cur || cur.phase !== "reveal") return;

    const playersWithLikes = applyLikesToPlayers(cur.players || [], cur.round);
    const totalRounds = cur.settings?.totalRounds || 5;
    const isLast = cur.roundNumber >= totalRounds;

    await updateRoom({
      ...cur,
      players: playersWithLikes,
      phase: isLast ? "final" : "scoreboard",
    });
  }

  function handleRestart() {
    if (!isHost || !gameState) return;
    const resetPlayers = gameState.players.map((p) => createFreshPlayer(p.name));
    updateRoom({
      ...gameState,
      phase: "lobby",
      players: resetPlayers,
      roundNumber: 0,
      round: null,
      lobbyExpiresAt: Date.now() + LOBBY_TTL_MS,
    });
  }

  // ── РЕНДЕР ─────────────────────────────────────────────────────────────────

  if (!roomCode) {
    return (
      <JoinScreen
        playerName={playerName}
        setPlayerName={setPlayerName}
        codeInput={codeInput}
        setCodeInput={setCodeInput}
        onCreate={createRoom}
        onJoin={joinRoom}
        error={error}
        busy={busy}
      />
    );
  }

  if (!gameState) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, textAlign: "center", padding: "36px 0" }}>
        <ConnectionBanner status={connStatus} onRetry={forceReconnect} />
        <div style={{ fontSize: "2.6rem" }}>⏳</div>
        <p style={{ margin: 0, fontWeight: 700, fontSize: "1.05rem" }}>Відновлення сесії...</p>
        <p style={{ margin: 0, color: "var(--text2)", fontSize: "0.9rem" }}>
          Кімната {roomCode} · {playerName}
        </p>
        <button className="btn-secondary" onClick={() => resetLocalRoom()} style={{ marginTop: 8 }}>
          Вийти на екран підключення
        </button>
      </div>
    );
  }

  const phase = gameState.phase;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <LeaveButtonPortal isHost={isHost} leaveRoom={leaveRoom} />
      <ConnectionBanner status={connStatus} onRetry={forceReconnect} />

      {phase === "lobby" && (
        <LobbyScreen
          gameState={gameState}
          roomCode={roomCode}
          playerName={playerName}
          isHost={isHost}
          onUpdateSettings={(nextSettings) => updateRoom({ ...gameState, settings: nextSettings })}
          onKick={handleKickPlayer}
          onStart={handleStartGame}
        />
      )}

      {phase === "write" && gameState.round && (
        <WriteScreen
          gameState={gameState}
          playerName={playerName}
          isHost={isHost}
          onSubmitLie={(lieText, isAuto) =>
            patchRoundField(
              "submissions",
              playerName,
              { text: lieText, normalized: normalizeText(lieText), isAuto, editing: false },
              "write",
              gameState.round.id
            )
          }
          onSetEditing={(editingFlag, currentSub) => {
            if (!currentSub?.text) return Promise.resolve(false);
            return patchRoundField(
              "submissions",
              playerName,
              { ...currentSub, editing: editingFlag },
              "write",
              gameState.round.id
            );
          }}
          onForceAdvance={advanceWriteToVote}
        />
      )}

      {phase === "vote" && gameState.round && (
        <VoteScreen
          gameState={gameState}
          playerName={playerName}
          isHost={isHost}
          onVote={(optionId) =>
            patchRoundField("votes", playerName, optionId, "vote", gameState.round.id)
          }
          onForceAdvance={advanceVoteToReveal}
        />
      )}

      {phase === "reveal" && gameState.round && (
        <RevealScreen
          gameState={gameState}
          playerName={playerName}
          isHost={isHost}
          onToggleLike={(optionId) => {
            const currentLike = gameState.round.likes?.[playerName];
            const nextVal = currentLike === optionId ? null : optionId;
            return patchRoundField("likes", playerName, nextVal, "reveal", gameState.round.id);
          }}
          onToggleReady={(readyFlag) =>
            patchRoundField("revealReady", playerName, readyFlag, "reveal", gameState.round.id)
          }
          onNext={handleRevealNext}
        />
      )}

      {phase === "scoreboard" && (
        <ScoreboardScreen
          gameState={gameState}
          playerName={playerName}
          isHost={isHost}
          onToggleReady={(readyFlag) =>
            gameState.round
              ? patchRoundField("scoreboardReady", playerName, readyFlag, "scoreboard", gameState.round.id)
              : Promise.resolve(false)
          }
          onNextRound={() => startNewRound(gameState, gameState.roundNumber + 1)}
        />
      )}

      {phase === "final" && (
        <FinalScreen
          gameState={gameState}
          playerName={playerName}
          isHost={isHost}
          onRestart={handleRestart}
        />
      )}
    </div>
  );
}

