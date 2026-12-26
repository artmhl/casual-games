# 🌐 Мультиплеєрна гра (Supabase Realtime)

> Спільні правила платформи, CSS-змінні, `registry.js`, `<GameRules />` і `content.json` описано в [../README_AI.md](../README_AI.md).

Використовуй цей режим, коли **кожен гравець грає на власному пристрої**. Синхронізація працює через спільну таблицю `rooms` у Supabase (JSONB `state` + Realtime `postgres_changes`).

---

## Файли

```text
src/games/<slug>/index.jsx     ← компонент гри (використовує useMultiplayerRoom)
src/games/<slug>/content.json  ← опціонально, для масивів 10+ елементів
src/games/registry.js          ← запис із тегом "мультиплеєр"
```

---

## Архітектура: Стандарт vs Escape Hatch

1. **Стандарт за замовчуванням:** використовуй платформний хук `src/lib/useMultiplayerRoom.js` + спільні компоненти `<RoomStatusBanner />`, `<RoomLeaveButton />` і `<RoomCodeCard />`. Хук вже бере на себе Realtime-підписку, мобільний reconnect (`visibilitychange`/`online`/`offline`/`pageshow`), 5с fallback-polling, `PGRST116` vs мережеву помилку, `lobbyExpiresAt`, 5-хв heartbeat хоста, автозавершення при `≤ 1` гравці, `cleanupStaleRooms` і race-safe оновлення (`patchRoom`).
2. **Вільний `JoinScreen`:** стартовий екран підключення **не замикається** в жорстку оболонку — гра вільно додає власний дизайн, налаштування, режими та форми, викликаючи `createRoom(...)` і `joinRoom(...)`.
3. **Escape hatch (аварійний вихід):** нижній рівень (`src/lib/supabase.js` і `src/lib/roomSession.js`) залишається публічним. Якщо гра потребує нестандартної мережевої моделі (наприклад, специфічних каналів Broadcast/Presence, додаткових запитів до БД або власної логіки життєвого циклу), **дозволено** перевизначати опції `useMultiplayerRoom`, поєднувати хук із прямими викликами `supabase` (як у `fake-fact`), або працювати напряму через `roomSession.js` + `supabase.js` — без жодних змін у ядрі платформи.

---

## Платформний API (`useMultiplayerRoom`, `RoomStatusBanner`, `RoomLeaveButton`, `RoomCodeCard`)

```js
import { useMultiplayerRoom, generateRoomCode } from "../../lib/useMultiplayerRoom";
import RoomStatusBanner from "../../components/RoomStatusBanner";
import RoomLeaveButton from "../../components/RoomLeaveButton";
import RoomCodeCard from "../../components/RoomCodeCard";
```

### Конфігуровані опції `useMultiplayerRoom(gameSlug, options)`

Усі опції необов'язкові й мають стандартні дефолти:

| Опція | Дефолт | Призначення |
|---|---|---|
| `minPlayers` | `2` | Мінімальна кількість гравців (повертається з хука для UI) |
| `maxPlayers` | `10` | Максимум при `joinRoom` (`null` / `Infinity` — без ліміту) |
| `lobbyTtlMs` | `10 * 60 * 1000` | Автовидалення неактивного лобі хостом (`0` / `null` — вимкнути) |
| `heartbeatMs` | `5 * 60 * 1000` | Інтервал оновлення `updated_at` хостом (`0` / `null` — вимкнути) |
| `staleRoomTtlMs` | `2 * 60 * 60 * 1000` | TTL покинутих кімнат для `cleanupStaleRooms` у `createRoom` |
| `autoCloseOnSinglePlayer` | `true` | Закрити активну гру (поза `"lobby"`), якщо залишився `≤ 1` активний гравець |
| `allowMidGameJoin` | `false` | Дозволити вхід у кімнату після старту (`phase !== "lobby"`) |
| `codeLength` | `4` | Довжина згенерованого коду кімнати |
| `codeAlphabet` | `"ABCDEFGHJKLMNPQRSTUVWXYZ"` | Алфавіт коду (без `I/O/0/1`, сумісний із `A–Z` фільтрами) |
| `createPlayer` | `(name) => ({ name })` | Фабрика об'єкта гравця (кастомні поля: `score`, `role` тощо) |
| `createInitialState` | `(hostName) => ({})` | Додаткові стартові поля `gameState` поверх `{ phase, host, players, lobbyExpiresAt }` |
| `onPlayerJoin` | додає `newPlayer` у `players` | Кастомна трансформація `state` при вході гравця |
| `onPlayerLeave` | фільтрує гравця з `players` | Очищення голосів/ролей або м'який вихід (`isLeft: true` як у `mafia`) |
| `isPlayerInRoom` | перевіряє `players.some(...)` | Перевірка активного членства гравця у кімнаті |
| `getActivePlayerCount` | `state.players.length` | Підрахунок активних гравців для `autoCloseOnSinglePlayer` |
| `clearNameOnReset` | `false` | Чи очищати `playerName` при виході на екран входу |
| `messages` | українські тексти | Перевизначення системних повідомлень (`roomNotFound`, `hostDissolved` тощо) |

### Що повертає хук

```js
const {
  roomCode,        // активний код кімнати або ""
  playerName,      // ім'я поточного гравця
  setPlayerName,   // для контрольованого інпута на JoinScreen
  gameState,       // єдине джерело правди (включно з phase, host, players) або null під час відновлення
  setGameState,    // escape hatch для локальних оновлень
  isHost,          // gameState?.host === playerName
  inRoom,          // Boolean(roomCode)
  busy,            // true під час createRoom / joinRoom
  error,           // рядок помилки або ""
  setError,
  connStatus,      // "connected" | "reconnecting" | "offline"
  createRoom,      // async (nameOverride?, extraInitialState?) => { ok, code?, state? }
  joinRoom,        // async (nameOverride?, codeOverride?) => { ok, code?, state? }
  leaveRoom,       // async () => void (хост розпускає, гравець викликає onPlayerLeave)
  updateRoom,      // async (newState) => boolean (повний запис, зазвичай від хоста)
  patchRoom,       // async (updater, { verify?, maxAttempts?, verifyDelayMs? }) => boolean
  syncRoom,        // async () => void
  forceReconnect,  // () => void (передається у RoomStatusBanner)
  resetLocalRoom,  // (message?) => void
} = useMultiplayerRoom(GAME_SLUG, options);
```

### Захист від паралельних кліків (`patchRoom`)

Оскільки `rooms.state` — один JSONB-об'єкт, одночасні голоси чи відповіді кількох гравців через `updateRoom` можуть перезаписати одне одного. Для дій гравців завжди використовуй `patchRoom`:

```js
await patchRoom(
  (cur) => {
    if (cur.phase !== "voting") return null; // повернення null скасовує запис
    return {
      ...cur,
      votes: { ...(cur.votes || {}), [playerName]: targetName },
    };
  },
  {
    // Опціональна перевірка через 320 мс, що наш запис не перезаписали (до 3 спроб)
    verify: (latest) =>
      latest.phase !== "voting" || latest.votes?.[playerName] === targetName,
  }
);
```

### Спільні UI-компоненти

- `<RoomStatusBanner status={connStatus} onRetry={forceReconnect} style={...} />` — банер втрати мережі / перепідключення.
- `<RoomLeaveButton isHost={isHost} onLeave={leaveRoom} hostConfirm="..." playerConfirm="..." />` — портал кнопки `🗑 Розпустити` / `🚪 Вийти` у `#game-header-action`.
- `<RoomCodeCard code={roomCode} />` — єдина клікабельна картка коду кімнати в лобі з копіюванням у буфер обміну та підтвердженням `✓ Код скопійовано!`.

---

## Мінімальний шаблон `src/games/<slug>/index.jsx`

> **Еталони у кодовій базі:**
> - [src/games/bunker/multiplayer.jsx](../src/games/bunker/multiplayer.jsx) — компактний еталон на `useMultiplayerRoom` + `patchRoom`.
> - [src/games/mafia/index.jsx](../src/games/mafia/index.jsx) — кастомні `isPlayerInRoom`, `onPlayerLeave` (`isLeft`), `autoCloseOnSinglePlayer: false` та власний `JoinScreen`.
> - [src/games/fake-fact/index.jsx](../src/games/fake-fact/index.jsx) — кастомний `createPlayer`, `patchRoom` з `verify` і поєднання з прямими викликами `supabase`.

```jsx
import { useState } from "react";
import { useMultiplayerRoom } from "../../lib/useMultiplayerRoom";
import GameRules from "../../components/GameRules";
import RoomStatusBanner from "../../components/RoomStatusBanner";
import RoomLeaveButton from "../../components/RoomLeaveButton";
import RoomCodeCard from "../../components/RoomCodeCard";

const GAME_SLUG = "my-mp-game"; // ОБОВ'ЯЗКОВО збігається зі slug у registry.js
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 10;

const GAME_RULES = [
  { icon: "🎯", title: "Суть гри", text: "Короткий опис механіки." },
  { icon: "🔄", title: "Хід раунду", items: ["Крок 1...", "Крок 2..."] },
];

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

export default function MyMultiplayerGame() {
  const [codeInput, setCodeInput] = useState("");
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
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    createInitialState: () => ({
      votes: {},
      roundEndsAt: null,
    }),
    onPlayerLeave: (state, leavingName) => {
      const nextVotes = { ...(state.votes || {}) };
      delete nextVotes[leavingName];
      return {
        ...state,
        players: (state.players || []).filter((p) => p.name !== leavingName),
        votes: nextVotes,
      };
    },
  });

  // 1. Вільний екран підключення (можна кастомізувати під гру)
  if (!roomCode) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <GameRules sections={GAME_RULES} />
        <input
          placeholder="Твоє ім'я"
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
          style={inputStyle}
        />
        <button
          className="btn-primary"
          onClick={() => createRoom()}
          disabled={!playerName.trim() || busy}
        >
          Створити кімнату
        </button>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            placeholder="Код кімнати"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            style={{ ...inputStyle, textTransform: "uppercase" }}
            maxLength={4}
          />
          <button
            className="btn-secondary"
            onClick={() => joinRoom(playerName, codeInput)}
            disabled={!playerName.trim() || codeInput.trim().length < 4 || busy}
            style={{ width: "auto", padding: "0 16px", whiteSpace: "nowrap" }}
          >
            Увійти
          </button>
        </div>
        {error && <p style={{ color: "#ef4444", margin: 0 }}>{error}</p>}
      </div>
    );
  }

  // 2. Екран відновлення після перезавантаження
  if (!gameState) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12, textAlign: "center", padding: "40px 0" }}>
        <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />
        <p style={{ margin: 0, fontWeight: 700 }}>Відновлення сесії...</p>
        <p style={{ margin: 0, color: "var(--text2)" }}>Кімната {roomCode} · {playerName}</p>
        <button className="btn-secondary" onClick={() => resetLocalRoom()}>
          Вийти на екран підключення
        </button>
      </div>
    );
  }

  const { phase } = gameState;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <RoomLeaveButton isHost={isHost} onLeave={leaveRoom} />
      <RoomStatusBanner status={connStatus} onRetry={forceReconnect} />

      {phase === "lobby" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <RoomCodeCard code={roomCode} />
          <p style={{ color: "var(--text2)", margin: 0 }}>
            Гравці ({gameState.players.length}/{MAX_PLAYERS}):{" "}
            {gameState.players.map((p) => p.name).join(", ")}
          </p>
          {isHost ? (
            <button
              className="btn-primary"
              disabled={gameState.players.length < MIN_PLAYERS}
              onClick={() =>
                updateRoom({
                  ...gameState,
                  phase: "play",
                  roundEndsAt: Date.now() + 60 * 1000,
                })
              }
            >
              Почати гру {gameState.players.length < MIN_PLAYERS ? `(мін. ${MIN_PLAYERS})` : ""}
            </button>
          ) : (
            <p style={{ color: "var(--text2)", textAlign: "center" }}>Очікуємо хоста...</p>
          )}
        </div>
      )}

      {phase === "play" && (
        <button
          className="btn-primary"
          onClick={() =>
            patchRoom((cur) => ({
              ...cur,
              votes: { ...(cur.votes || {}), [playerName]: true },
            }))
          }
        >
          Зробити дію
        </button>
      )}
    </div>
  );
}
```

---

## Escape Hatch: пряма робота з `supabase.js` і `roomSession.js`

Якщо гра не вписується в модель `useMultiplayerRoom` (наприклад, кастомний Realtime Broadcast або інша таблиця):
- `import { supabase, isSupabaseConfigured } from "../../lib/supabase";` — враховуй, що `supabase` може бути `null`, якщо не задано `.env`.
- `import { saveRoomSession, loadRoomSession, clearRoomSession, cleanupStaleRooms } from "../../lib/roomSession";`
- Обов'язкові інваріанти при прямій роботі:
  1. Завжди передавай `game: GAME_SLUG` в `.insert(...)` і фільтруй `.eq("game", GAME_SLUG)` у `.select(...)`.
  2. **Ніколи не видаляй кімнату в `beforeunload`** (це вбиває кімнату при F5 / pull-to-refresh).
  3. Завжди повертай `() => supabase.removeChannel(channel)` у `useEffect` (сумісність зі `StrictMode`).
  4. Розрізняй `fetchError.code === "PGRST116"` (кімнати немає) від тимчасової мережевої помилки.

---

## Схема таблиці `rooms` у Supabase (довідково, вже налаштовано)

```sql
create table rooms (
  code        text primary key,
  game        text not null,
  state       jsonb not null default '{}',
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);
-- RLS увімкнено з публічними політиками select/insert/update/delete;
-- таблицю додано до публікації supabase_realtime.
```

---

## Чекліст мультиплеєрної гри

- [ ] Зареєстровано в `src/games/registry.js` із системним тегом `"мультиплеєр"`.
- [ ] Використано `useMultiplayerRoom(GAME_SLUG, options)` (або обґрунтований escape hatch через `roomSession.js` + `supabase.js`).
- [ ] На екранах активної кімнати підключено `<RoomLeaveButton />` і `<RoomStatusBanner />`, у лобі — `<RoomCodeCard code={roomCode} />`, а на `JoinScreen` — `<GameRules />`.
- [ ] Усі одночасні дії гравців (голоси, відповіді, готовність) записуються через `patchRoom`, щоб уникнути race condition у JSONB.
- [ ] В `onPlayerLeave` очищаються специфічні поля гри (голоси, ролі, статуси), а таймери зберігають кінцевий timestamp (`endsAt`) у `gameState`.
- [ ] При перезапуску в лобі (`handleRestart`) оновлюється `lobbyExpiresAt`.

