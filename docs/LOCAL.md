# 📱 Локальна гра (Pass-and-Play)

> Спільні правила платформи, CSS-змінні, `registry.js`, `<GameRules />` і `content.json` описано в [../README_AI.md](../README_AI.md).

Використовуй цей режим, коли **всі грають на одному пристрої** (передача телефону по колу).

---

## Файли

```text
src/games/<slug>/index.jsx     ← компонент гри (використовує localSession.js)
src/games/<slug>/content.json  ← опціонально, для масивів 10+ елементів
src/games/registry.js          ← запис із тегом "pass-and-play"
```

---

## Платформний API (`src/lib/localSession.js`)

Усі локальні ігри використовують `src/lib/localSession.js` (збереження в `localStorage` з автоматичним fallback у `sessionStorage`, TTL активної партії — 4 год).

```js
import {
  useLocalSession,   // [session, setSession, resetSession] = useLocalSession(slug, initialState, options?)
  loadLocalPlayers,  // loadLocalPlayers(slug, []) → string[]
  saveLocalPlayers,  // saveLocalPlayers(slug, players)
  loadLocalPref,     // loadLocalPref(slug, "cats", defaultVal) → будь-який JSON-серіалізований стан
  saveLocalPref,     // saveLocalPref(slug, "cats", val)
  hasLocalSession,   // hasLocalSession(slug, ttlMs?) → boolean
  loadLocalSession,  // loadLocalSession(slug, ttlMs?) → { state, savedAt } | null
  saveLocalSession,  // saveLocalSession(slug, state)
  clearLocalSession, // clearLocalSession(slug)
} from "../../lib/localSession";
```

### Як працює `useLocalSession(gameSlug, initialState, options?)`
- **Автозбереження:** зберігає `session`, поки `isActive(session)` повертає `true`, і автоматично очищає сховище при поверненні в `setup` або виклику `resetSession(overrides?)`.
- **Дефолтний `isActive`:** перевіряє `state.phase !== "setup"` або `state.screen !== "setup"` (підтримує обидва ключі). За потреби можна передати власний `options = { isActive: (s) => ..., ttlMs }`.
- **Платформне відновлення у `GamePage.jsx`:**
  - при прямому `F5` / pull-to-refresh гра відновлюється миттєво;
  - при виході через `← Назад` і повторному відкритті `GamePage` автоматично показує діалог **«Продовжити гру / Нова гра»**. Власний діалог відновлення не пиши.
- **Ніколи не звертайся напряму до `localStorage`** без `try/catch` (приватний режим Safari кидає виняток) — для налаштувань і списків використовуй `loadLocalPref` / `saveLocalPref` та `loadLocalPlayers` / `saveLocalPlayers`.

---

## Мінімальний шаблон `src/games/<slug>/index.jsx`

> **Еталон у кодовій базі:** [src/games/spy/index.jsx](../src/games/spy/index.jsx) (повний цикл, преференси, персистентний таймер) або [src/games/who-am-i/index.jsx](../src/games/who-am-i/index.jsx) (проста структура).

```jsx
import { useState, useEffect } from "react";
import {
  useLocalSession,
  loadLocalPlayers,
  saveLocalPlayers,
} from "../../lib/localSession";
import GameRules from "../../components/GameRules";
// import content from "./content.json";

const GAME_SLUG = "my-game"; // ОБОВ'ЯЗКОВО збігається зі slug у registry.js

const INITIAL_SESSION = {
  phase: "setup", // "setup" | "play" | "result" (поки "setup" — сесія не зберігається)
  roundPlayers: [],
  timerEndsAt: null, // для таймерів завжди зберігай кінцевий timestamp у ms
};

const GAME_RULES = [
  { icon: "🎯", title: "Суть гри", text: "Короткий опис мети та правил." },
  { icon: "🔄", title: "Хід гри", items: ["Крок 1...", "Крок 2..."] },
  { icon: "🏆", title: "Перемога", text: "Умови перемоги." },
];

export default function MyLocalGame() {
  const [players, setPlayers] = useState(() => loadLocalPlayers(GAME_SLUG, []));
  const [session, setSession, resetSession] = useLocalSession(
    GAME_SLUG,
    INITIAL_SESSION
  );

  useEffect(() => saveLocalPlayers(GAME_SLUG, players), [players]);

  const { phase } = session;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {phase === "setup" && (
        <>
          <GameRules sections={GAME_RULES} />
          {/* Вільний SetupScreen: вибір гравців, режимів, налаштувань */}
          <button
            className="btn-primary"
            disabled={players.length < 3}
            onClick={() =>
              setSession({
                ...INITIAL_SESSION,
                phase: "play",
                roundPlayers: [...players],
                timerEndsAt: Date.now() + 5 * 60 * 1000,
              })
            }
          >
            Почати гру
          </button>
        </>
      )}

      {phase === "play" && (
        <div>
          {/* Ігровий процес (+ екран передачі телефону, якщо ролі таємні) */}
          <button
            className="btn-primary"
            onClick={() => setSession((prev) => ({ ...prev, phase: "result" }))}
          >
            Завершити раунд
          </button>
        </div>
      )}

      {phase === "result" && (
        <button className="btn-primary" onClick={() => resetSession()}>
          Нова гра
        </button>
      )}
    </div>
  );
}
```

---

## Персистентні таймери

Не зберігай залишок секунд лише в локальному `useState` — після блокування телефону або `F5` він зіб'ється. Зберігай у сесії кінцевий timestamp (`timerEndsAt = Date.now() + durationMs`) і перераховуй залишок у `setInterval` + на події `visibilitychange`:

```js
const calcLeft = () => Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
```

---

## Правила та чекліст локальної гри

- [ ] Зареєстровано в `src/games/registry.js` із системним тегом `"pass-and-play"`.
- [ ] Використано `useLocalSession(GAME_SLUG, INITIAL_SESSION)` (з `phase` або `screen`, де початковий стан `"setup"`).
- [ ] Списки гравців і налаштування збережено через `loadLocalPlayers`/`saveLocalPlayers` та `loadLocalPref`/`saveLocalPref` (без прямого `localStorage`).
- [ ] Усі таймери базуються на збереженому timestamp (`timerEndsAt` / `discussionEndsAt`) і оновлюються після `visibilitychange`.
- [ ] Повний цикл: `setup` → (передача телефону, якщо ролі таємні) → `play` → `result` → `resetSession()`.
- [ ] Стартовий екран містить `<GameRules sections={...} />`, але вільно оформлює власні налаштування й режими.

