import { useState } from "react";
import LocalGame from "./local";
import MultiplayerGame from "./multiplayer";
import { loadRoomSession } from "../../lib/roomSession";
import { hasLocalSession } from "../../lib/localSession";
import GameRules from "../../components/GameRules";

const BUNKER_RULES = [
  {
    icon: "🎯",
    title: "Суть гри",
    text: "Світ спіткала випадкова катастрофа. Місць у бункері завжди на одне менше, ніж гравців — після дебатів компанія таємно голосує, кого доведеться залишити за дверима.",
  },
  {
    icon: "🃏",
    title: "Картка персонажа",
    text: "Кожен учасник отримує унікальний випадковий набір із 4 характеристик: 💼 Професія, 🩺 Здоров'я, 😱 Особливість / фобія та 🎒 Предмет у рюкзаку.",
  },
  {
    icon: "🔄",
    title: "Хід гри",
    items: [
      "Катастрофа — усі знайомляться з умовами виживання.",
      "Роздача ролей — кожен таємно переглядає свою картку.",
      "Обговорення — таймер на 5, 7 або 10 хв: переконай інших, чому саме ти потрібен бункеру.",
      "Голосування та фінал — кожен таємно обирає одного гравця на вигнання (за себе голосувати не можна). При нічиїй виганяється перший кандидат за списком; його повна картка розкривається на екрані результатів.",
    ],
  },
  {
    icon: "📱",
    title: "Локальний режим (один телефон)",
    text: "Телефон передається по колу: спочатку кожен по черзі відкриває свою картку, а на етапі голосування так само по черзі робить таємний вибір. Партія й таймер автоматично зберігаються.",
  },
  {
    icon: "🌐",
    title: "Онлайн-режим (різні пристрої)",
    text: "Хост створює кімнату з кодом із 4 символів і обирає час обговорення; решта приєднуються зі своїх смартфонів. Кожен бачить власну картку для довідки під час обговорення і голосує зі свого екрана. Хост керує переходом між фазами.",
  },
];

export default function UniversalBunker() {
  const [mode, setMode] = useState(() => {
    if (loadRoomSession("bunker")) return "multiplayer";
    if (hasLocalSession("bunker")) return "local";
    return null;
  });

  if (mode === "local") return <LocalGame />;
  if (mode === "multiplayer") return <MultiplayerGame />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, padding: "10px 0" }}>
      <div style={{ textAlign: "center", marginBottom: 12 }}>
        <div style={{ fontSize: "3.5rem", marginBottom: 16 }}>🏚️</div>
        <h1 style={{ fontSize: "2.4rem", fontWeight: 900, background: "linear-gradient(180deg, #ffffff 0%, var(--accent2) 100%)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", margin: "0 0 8px 0" }}>
          БУНКЕР
        </h1>
        <p style={{ color: "var(--text2)", fontSize: "1rem", maxWidth: 400, margin: "0 auto", lineHeight: 1.5 }}>
          Катастрофа вже близько. Вирішіть, хто гідний потрапити у бункер і врятувати людство.
        </p>
      </div>

      <GameRules sections={BUNKER_RULES} />

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Local Mode Button */}
        <button 
          onClick={() => setMode("local")}
          style={{
            background: "linear-gradient(135deg, rgba(124, 106, 247, 0.15), rgba(26, 26, 36, 0.8))",
            border: "1px solid rgba(124, 106, 247, 0.4)",
            borderRadius: "var(--radius)",
            padding: "24px 20px",
            textAlign: "left",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 20,
            transition: "transform 0.2s, box-shadow 0.2s",
            boxShadow: "0 8px 32px rgba(0, 0, 0, 0.2)",
            fontFamily: "inherit"
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 12px 40px rgba(124, 106, 247, 0.2)"; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "0 8px 32px rgba(0, 0, 0, 0.2)"; }}
        >
          <div style={{ fontSize: "2.5rem", background: "var(--bg3)", borderRadius: "16px", width: 68, height: 68, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 4px 12px rgba(0,0,0,0.3)" }}>
            📱
          </div>
          <div>
            <h3 style={{ margin: "0 0 6px 0", fontSize: "1.25rem", color: "var(--text)", fontWeight: 800 }}>Грати локально</h3>
            <p style={{ margin: 0, color: "var(--text2)", fontSize: "0.85rem", lineHeight: 1.45 }}>
              Всі гравці використовують один пристрій (передача по колу). Підходить для гри поряд один з одним.
            </p>
          </div>
        </button>

        {/* Multiplayer Mode Button */}
        <button 
          onClick={() => setMode("multiplayer")}
          style={{
            background: "linear-gradient(135deg, rgba(249, 115, 22, 0.15), rgba(26, 26, 36, 0.8))",
            border: "1px solid rgba(249, 115, 22, 0.4)",
            borderRadius: "var(--radius)",
            padding: "24px 20px",
            textAlign: "left",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 20,
            transition: "transform 0.2s, box-shadow 0.2s",
            boxShadow: "0 8px 32px rgba(0, 0, 0, 0.2)",
            fontFamily: "inherit"
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 12px 40px rgba(249, 115, 22, 0.2)"; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "0 8px 32px rgba(0, 0, 0, 0.2)"; }}
        >
          <div style={{ fontSize: "2.5rem", background: "var(--bg3)", borderRadius: "16px", width: 68, height: 68, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: "0 4px 12px rgba(0,0,0,0.3)" }}>
            🌐
          </div>
          <div>
            <h3 style={{ margin: "0 0 6px 0", fontSize: "1.25rem", color: "var(--text)", fontWeight: 800 }}>Грати онлайн</h3>
            <p style={{ margin: 0, color: "var(--text2)", fontSize: "0.85rem", lineHeight: 1.45 }}>
              Кожен гравець використовує власний смартфон. Підходить для більшого занурення та таємності.
            </p>
          </div>
        </button>
      </div>
    </div>
  );
}
