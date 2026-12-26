/**
 * РЕЄСТР ІГОР
 * ============
 * Щоб додати нову гру:
 * 1. Створи папку src/games/<slug>/
 * 2. Додай файл src/games/<slug>/index.jsx
 * 3. Додай запис нижче
 *
 * Більше деталей — дивись README_AI.md
 */

import { lazy } from "react";

const games = [
        {
                slug: "fake-fact",
                title: "Фейк-факт",
                description: "Вигадай правдоподібну брехню до реального дикого факту та обмани друзів у стилі Fibbage!",
                emoji: "🧨",
                minPlayers: 3,
                maxPlayers: 10,
                tags: ["мультиплеєр", "компанія", "блеф", "вікторина"],
                component: lazy(() => import("./fake-fact/index.jsx")),
        },
        {
                slug: "mafia",
                title: "Мафія",
                description: "Мультиплеєрна гра на дедукцію. Мирні vs Мафія — кожен на своєму пристрої, реальний час.",
                emoji: "🎭",
                minPlayers: 5,
                maxPlayers: 12,
                tags: ["мультиплеєр", "компанія", "блеф"],
                component: lazy(() => import("./mafia/index.jsx")),
        },
        {
                slug: "spy",
                title: "Шпигун",
                description: "Знайди шпигуна серед гравців! 4 режими, таємні ролі, таймер та голосування. Локально або онлайн.",
                emoji: "🕵️",
                minPlayers: 3,
                maxPlayers: 10,
                tags: ["мультиплеєр", "pass-and-play", "компанія", "блеф", "детектив"],
                component: lazy(() => import("./spy/index.jsx")),
        },
        {
                slug: "toxic-interview",
                title: "Токсичне Інтерв'ю",
                description: "Кандидат приховує свою ваду, HR-ці не знають кандидата — співбесіда на межі здорового глузду!",
                emoji: "☠️",
                minPlayers: 3,
                maxPlayers: 10,
                tags: ["pass-and-play", "компанія", "рольова"],
                component: lazy(() => import("./toxic-interview/index.jsx")),
        },
        {
                slug: "who-am-i",
                title: "Хто я: Токсичне дзеркало",
                description: "Вгадай слово в себе на лобі, поки твої друзі відповідають на питання з максимально токсичними або абсурдними умовами!",
                emoji: "🪞",
                minPlayers: 2,
                maxPlayers: 15,
                tags: ["pass-and-play", "компанія", "веселощі", "вгадування"],
                component: lazy(() => import("./who-am-i/index.jsx")),
        },
        {
                slug: "bunker",
                title: "Бункер",
                description: "Катастрофа! Оберіть, хто потрапить у бункер. Ролі, голосування та інтриги. Локально або онлайн.",
                emoji: "🏚️",
                minPlayers: 3,
                maxPlayers: 5,
                tags: ["мультиплеєр", "pass-and-play", "компанія", "ролі", "голосування"],
                component: lazy(() => import("./bunker/index.jsx")),
        },
        {
                slug: "fake-artist",
                title: "Фальшивий художник",
                description: "Один з гравців не знає слова — хто це? Малюйте разом і знайдіть фальшивого художника!",
                emoji: "🎨",
                minPlayers: 3,
                maxPlayers: 8,
                tags: ["pass-and-play", "компанія", "блеф", "малювання"],
                component: lazy(() => import("./fake-artist/index.jsx")),
        },
];

export default games;
