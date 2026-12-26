// src/games/spy/index.jsx
// Універсальна гра "Шпигун" — вибір між локальним (Pass-and-Play) та онлайн-режимом.

import { useState } from "react";
import SpyLocalGame from "./local";
import SpyMultiplayer from "./multiplayer";
import { loadRoomSession } from "../../lib/roomSession";
import { hasLocalSession } from "../../lib/localSession";
import GameRules from "../../components/GameRules";

const GAME_SLUG = "spy";

const SPY_RULES = [
  {
    icon: "🎯",
    title: "Суть гри",
    text: "Усі мирні гравці дізнаються секретне слово й категорію, а Шпигун бачить лише категорію. Під час таймера гравці ставлять одне одному обережні запитання, щоб вирахувати Шпигуна і не видати йому слово.",
  },
  {
    icon: "🎮",
    title: "4 режими гри",
    items: [
      "🕵️ Класика (мін. 3 гр.) — 1 Шпигун проти всіх.",
      "🔧 Агент+ (мін. 3 гр.) — кожен гравець і Шпигун отримують додатковий гаджет або таємне завдання.",
      "👥 Два шпигуни (мін. 4 гр.) — двоє Шпигунів, які НЕ знають одне одного.",
      "🤝 Зрадник (мін. 4 гр.) — Зрадник знає і Слово, і Шпигуна та непомітно допомагає йому.",
    ],
  },
  {
    icon: "🏆",
    title: "Перемога та зважений рандом",
    items: [
      "Мирні перемагають, якщо викриють Шпигуна (у режимі зі Зрадником — також якщо розкриють Зрадника).",
      "Шпигун перемагає, якщо його не викрили або якщо він точно назве секретне слово.",
      "В обох режимах працює зважений рандом: хто щойно був Шпигуном, матиме менший шанс випасти ним знову в наступних раундах.",
    ],
  },
  {
    icon: "📱",
    title: "Локальний режим (один телефон)",
    text: "Телефон передається по колу для перегляду ролей, потім запускається спільний таймер (3, 5, 7 або 10 хв), після чого компанія голосує вголос і розкриває карти. Партія й таймер автоматично зберігаються.",
  },
  {
    icon: "🌐",
    title: "Онлайн-режим (різні пристрої)",
    text: "Хост створює кімнату з кодом із 4 символів і налаштовує режим, категорії та час обговорення; решта приєднуються зі своїх смартфонів (3–10 гравців). Кожен бачить власну картку з можливістю приховати екран, синхронний таймер і таємно голосує зі свого пристрою. Після підрахунку голосів слово залишається прихованим до фінального розкриття, щоб викритий Шпигун мав останній шанс вгадати його.",
  },
];

export default function UniversalSpyGame() {
  const [mode, setMode] = useState(() => {
    if (loadRoomSession(GAME_SLUG)) return "multiplayer";
    if (hasLocalSession(GAME_SLUG)) return "local";
    return null;
  });

  if (mode === "local") return <SpyLocalGame />;
  if (mode === "multiplayer") return <SpyMultiplayer />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, padding: "6px 0" }}>
      {/* Hero */}
      <div
        style={{
          background: "linear-gradient(135deg, #1c0533 0%, #0f0f13 100%)",
          border: "1px solid #4c1d82",
          borderRadius: "var(--radius)",
          padding: "26px 20px",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: "3.3rem", marginBottom: 12 }}>🕵️</div>
        <h1
          style={{
            fontSize: "2.2rem",
            fontWeight: 900,
            background: "linear-gradient(90deg, #60a5fa, #c084fc)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
            backgroundClip: "text",
            margin: "0 0 8px",
            letterSpacing: "-0.02em",
          }}
        >
          ШПИГУН
        </h1>
        <p
          style={{
            color: "var(--text2)",
            fontSize: "0.95rem",
            maxWidth: 380,
            margin: "0 auto",
            lineHeight: 1.5,
          }}
        >
          Вгадай слово. Знайди зрадника. Не видай себе.
        </p>
      </div>

      <GameRules sections={SPY_RULES} />

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Локальний режим */}
        <button
          type="button"
          onClick={() => setMode("local")}
          style={{
            background:
              "linear-gradient(135deg, rgba(124, 106, 247, 0.16), rgba(26, 26, 36, 0.85))",
            border: "1px solid rgba(124, 106, 247, 0.45)",
            borderRadius: "var(--radius)",
            padding: "22px 18px",
            minHeight: 88,
            textAlign: "left",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 18,
            transition: "transform 0.2s, box-shadow 0.2s",
            boxShadow: "0 8px 28px rgba(0, 0, 0, 0.22)",
            fontFamily: "inherit",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = "translateY(-2px)";
            e.currentTarget.style.boxShadow =
              "0 12px 36px rgba(124, 106, 247, 0.22)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = "translateY(0)";
            e.currentTarget.style.boxShadow = "0 8px 28px rgba(0, 0, 0, 0.22)";
          }}
        >
          <div
            style={{
              fontSize: "2.3rem",
              background: "var(--bg3)",
              borderRadius: "16px",
              width: 64,
              height: 64,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
            }}
          >
            📱
          </div>
          <div>
            <h3
              style={{
                margin: "0 0 6px",
                fontSize: "1.2rem",
                color: "var(--text)",
                fontWeight: 800,
              }}
            >
              Грати локально
            </h3>
            <p
              style={{
                margin: 0,
                color: "var(--text2)",
                fontSize: "0.85rem",
                lineHeight: 1.45,
              }}
            >
              Один телефон на всіх із передачею по колу. Ідеально для компанії за
              одним столом.
            </p>
          </div>
        </button>

        {/* Онлайн-режим */}
        <button
          type="button"
          onClick={() => setMode("multiplayer")}
          style={{
            background:
              "linear-gradient(135deg, rgba(59, 130, 246, 0.16), rgba(26, 26, 36, 0.85))",
            border: "1px solid rgba(59, 130, 246, 0.45)",
            borderRadius: "var(--radius)",
            padding: "22px 18px",
            minHeight: 88,
            textAlign: "left",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 18,
            transition: "transform 0.2s, box-shadow 0.2s",
            boxShadow: "0 8px 28px rgba(0, 0, 0, 0.22)",
            fontFamily: "inherit",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = "translateY(-2px)";
            e.currentTarget.style.boxShadow =
              "0 12px 36px rgba(59, 130, 246, 0.22)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = "translateY(0)";
            e.currentTarget.style.boxShadow = "0 8px 28px rgba(0, 0, 0, 0.22)";
          }}
        >
          <div
            style={{
              fontSize: "2.3rem",
              background: "var(--bg3)",
              borderRadius: "16px",
              width: 64,
              height: 64,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
            }}
          >
            🌐
          </div>
          <div>
            <h3
              style={{
                margin: "0 0 6px",
                fontSize: "1.2rem",
                color: "var(--text)",
                fontWeight: 800,
              }}
            >
              Грати онлайн
            </h3>
            <p
              style={{
                margin: 0,
                color: "var(--text2)",
                fontSize: "0.85rem",
                lineHeight: 1.45,
              }}
            >
              Кожен зі свого смартфона: синхронні ролі, таймер і таємне
              голосування в реальному часі.
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
