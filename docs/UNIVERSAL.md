# 🔀 Універсальна гра (Local + Multiplayer)

> Спільні правила платформи описано в [../README_AI.md](../README_AI.md). Деталі реалізації кожного режиму — у [LOCAL.md](LOCAL.md) та [MULTIPLAYER.md](MULTIPLAYER.md).

Використовуй цей шаблон, коли гра підтримує **обидва режими** — локальний на одному телефоні та онлайн на різних пристроях — зі спільним `content.json`.

---

## Файли

```text
src/games/<slug>/index.jsx        ← екран вибору режиму + <GameRules /> + авто-відновлення
src/games/<slug>/local.jsx        ← локальний режим (за правилами docs/LOCAL.md)
src/games/<slug>/multiplayer.jsx  ← онлайн-режим (за правилами docs/MULTIPLAYER.md)
src/games/<slug>/content.json     ← спільна база даних для обох режимів
src/games/registry.js             ← запис із ОБИДВОМА тегами: ["мультиплеєр", "pass-and-play", ...]
```

---

## Як перевести існуючу гру в універсальну

1. Перейменуй поточний `index.jsx` у `local.jsx` (або `multiplayer.jsx`) — **не переписуй** існуючий робочий режим з нуля.
2. Якщо в існуючому файлі був `<GameRules />`, перенеси його в новий `index.jsx` (опиши спільні правила та відмінності 📱 Локального і 🌐 Онлайн режимів).
3. Створи відсутній режим (`multiplayer.jsx` або `local.jsx`), перевикористовуючи спільний `content.json`.
4. Створи новий `index.jsx` із перевіркою **обох** сесій — `loadRoomSession(GAME_SLUG)` і `hasLocalSession(GAME_SLUG)` (спочатку онлайн, потім локальна).
5. У `src/games/registry.js` переконайся, що в `tags` є **обидва** системні теги: `"мультиплеєр"` і `"pass-and-play"`.

---

## Мінімальний шаблон `src/games/<slug>/index.jsx`

> **Еталон у кодовій базі:** [src/games/bunker/index.jsx](../src/games/bunker/index.jsx) (+ `local.jsx` і `multiplayer.jsx`).

```jsx
import { useState } from "react";
import LocalGame from "./local";
import MultiplayerGame from "./multiplayer";
import { loadRoomSession } from "../../lib/roomSession";
import { hasLocalSession } from "../../lib/localSession";
import GameRules from "../../components/GameRules";

const GAME_SLUG = "my-game"; // ОБОВ'ЯЗКОВО збігається зі slug у registry.js

const UNIVERSAL_RULES = [
  { icon: "🎯", title: "Суть гри", text: "Спільна мета гри." },
  { icon: "🔄", title: "Хід гри", items: ["Крок 1...", "Крок 2..."] },
  { icon: "📱", title: "Локальний режим", text: "Особливості гри на одному пристрої." },
  { icon: "🌐", title: "Онлайн-режим", text: "Особливості гри на різних пристроях." },
];

export default function UniversalGame() {
  // Авто-відкриття активного режиму після F5 або натискання «Продовжити гру»
  const [mode, setMode] = useState(() => {
    if (loadRoomSession(GAME_SLUG)) return "multiplayer";
    if (hasLocalSession(GAME_SLUG)) return "local";
    return null;
  });

  if (mode === "local") return <LocalGame />;
  if (mode === "multiplayer") return <MultiplayerGame />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <h2 style={{ textAlign: "center", margin: 0 }}>Оберіть режим гри</h2>
      <GameRules sections={UNIVERSAL_RULES} />
      <button className="btn-primary" onClick={() => setMode("local")}>
        📱 Грати локально (на одному пристрої)
      </button>
      <button className="btn-secondary" onClick={() => setMode("multiplayer")}>
        🌐 Грати онлайн (на різних пристроях)
      </button>
    </div>
  );
}
```

---

## Чекліст універсальної гри

- [ ] Зареєстровано в `src/games/registry.js` з обома системними тегами: `"мультиплеєр"` і `"pass-and-play"`.
- [ ] Обидва режими ізольовані у `local.jsx` та `multiplayer.jsx` і ділять спільний `content.json`.
- [ ] `index.jsx` перевіряє `loadRoomSession(GAME_SLUG)` (пріоритет) і `hasLocalSession(GAME_SLUG)` при ініціалізації стану `mode`.
- [ ] `<GameRules />` розміщено на екрані вибору режиму в `index.jsx` і описує обидва режими без дублювання всередині `local.jsx` / `multiplayer.jsx`.
- [ ] Виконано вимоги з [LOCAL.md](LOCAL.md) для `local.jsx` та з [MULTIPLAYER.md](MULTIPLAYER.md) для `multiplayer.jsx`.

