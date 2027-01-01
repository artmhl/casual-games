# ◈ GameHub

Модульна платформа для казуальних ігор, побудована на React + Vite.  
Підтримує локальні ігри на одному пристрої (Pass-and-Play), **Онлайн Мультиплеєр** (через Supabase Realtime) та **Універсальні ігри** з обома режимами.  
Кожна гра — незалежний модуль. Нові ігри додаються без зміни ядра платформи.

---

## Стек

![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Realtime-3ECF8E?style=flat-square&logo=supabase&logoColor=white)

---

## Швидкий старт

### 1. Змінні середовища (Мультиплеєр)
Для роботи мультиплеєрних ігор потрібен безкоштовний проєкт на [Supabase](https://supabase.com/).  
Скопіюйте файл `.env.example` у `.env` та вкажіть ваші ключі:
```env
VITE_SUPABASE_URL=ваша_url_адреса
VITE_SUPABASE_ANON_KEY=ваш_секретний_ключ
```
*(При розгортанні на Vercel не забудьте додати ці змінні в налаштуваннях проєкту)*

### 2. Запуск локально
```bash
npm install
npm run dev
```

### 3. Перевірка якості
```bash
npm run lint
npm run build
```

---

## Структура проєкту

```text
vercel.json                    ← SPA rewrite для коректних перезавантажень на Vercel
README_AI.md                   ← базовий гайд і маршрутизатор для ШІ
docs/
├── LOCAL.md                   ← специфікація локальних ігор
├── MULTIPLAYER.md             ← специфікація онлайн-ігор (useMultiplayerRoom + escape hatch)
└── UNIVERSAL.md               ← специфікація універсальних ігор
src/
├── games/
│   ├── registry.js            ← реєстр ігор та їх метадані (єдиний файл ядра, що оновлюється)
│   └── <slug>/
│       ├── index.jsx          ← основний компонент (або екран вибору режиму)
│       ├── local.jsx          ← (опціонально) логіка локальної гри
│       ├── multiplayer.jsx    ← (опціонально) логіка онлайн-гри
│       └── content.json       ← (опціонально) база контенту гри
├── lib/
│   ├── localSession.js        ← локальні партії, списки гравців і налаштування
│   ├── useMultiplayerRoom.js  ← гнучкий хук онлайн-кімнат (Realtime, reconnect, patchRoom)
│   ├── roomSession.js         ← збереження онлайн-сесій та очищення старих кімнат
│   └── supabase.js            ← спільний Supabase-клієнт для мультиплеєра
├── components/                ← ядро UI (HomePage, GamePage, GameRules, RoomJoinForm, RoomStatusBanner, RoomLeaveButton, RoomCodeCard)
└── index.css                  ← глобальні стилі та CSS-змінні
```

Кожна гра доступна за адресою `/games/<slug>`.

---

## Як додати нову гру

Детальна модульна інструкція для ШІ починається з [README_AI.md](README_AI.md) і розгалужується на [docs/LOCAL.md](docs/LOCAL.md), [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md) та [docs/UNIVERSAL.md](docs/UNIVERSAL.md).

**1. Створи папку гри та компонент:**
```jsx
// src/games/my-game/index.jsx
import GameRules from "../../components/GameRules";

export default function MyGame() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <GameRules sections={[{ icon: "🎯", title: "Суть гри", text: "..." }]} />
    </div>
  );
}
```

**2. Зареєструй у `src/games/registry.js`:**
```js
import { lazy } from "react";

const games = [
  {
    slug: "my-game",
    title: "Моя гра",
    description: "Короткий опис",
    emoji: "🎮",
    minPlayers: 2,
    maxPlayers: 10,
    tags: ["мультиплеєр", "pass-and-play", "компанія"],
    // "мультиплеєр" — блок "Онлайн Мультиплеєр"
    // "pass-and-play" — локальна гра на одному пристрої
    // Обидва теги — бейдж "Локальна Мультиплеєр"
    component: lazy(() => import("./my-game/index.jsx")),
  },
];
export default games;
```

Гра автоматично з'явиться на головній сторінці.

---

## Правила для ігор

- Гра — повністю самодостатній React-компонент у межах `src/games/<slug>/`.
- Не імпортує нічого з інших ігор і не змінює ядро платформи.
- Використовує платформні утиліти: `GameRules`, `localSession.js`, `useMultiplayerRoom.js`, `RoomJoinForm`, `RoomStatusBanner`, `RoomLeaveButton`, `RoomCodeCard` (а для нестандартних онлайн-сценаріїв — прямий доступ до `roomSession.js` і `supabase.js`).
