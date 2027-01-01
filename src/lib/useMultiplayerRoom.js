/**
 * MULTIPLAYER ROOM HOOK (Supabase Realtime)
 * ==========================================
 * Гнучкий платформний хук для мультиплеєрних ігор GameHub.
 * Інкапсулює життєвий цикл кімнати: створення, вхід, Realtime-підписку,
 * мобільний reconnect, резервний polling, heartbeat, lobby TTL,
 * автозавершення та race-safe оновлення JSONB (patchRoom).
 *
 * Нижній рівень (src/lib/supabase.js + src/lib/roomSession.js) залишається
 * публічним як escape hatch для ігор із нестандартною мережевою моделлю.
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "./supabase";
import {
  saveRoomSession,
  loadRoomSession,
  clearRoomSession,
  cleanupStaleRooms,
} from "./roomSession";

const DEFAULT_LOBBY_TTL_MS = 10 * 60 * 1000; // 10 хв
const DEFAULT_HEARTBEAT_MS = 5 * 60 * 1000; // 5 хв
const DEFAULT_STALE_ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 год
const DEFAULT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // без I/O; сумісно з A-Z фільтрами

function pluralSymbols(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "символ";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "символи";
  return "символів";
}

const DEFAULT_MESSAGES = {
  noConfig: "Онлайн-режим недоступний: не налаштовано підключення до Supabase.",
  networkError: "Немає з'єднання з сервером.",
  missingName: "Спочатку введи своє ім'я.",
  invalidCode: (len) => `Код кімнати має містити ${len} ${pluralSymbols(len)}.`,
  createError: "Помилка створення кімнати. Спробуй ще раз.",
  roomNotFound: "Кімнату не знайдено.",
  gameAlreadyStarted: "Гра вже почалася.",
  nameTaken: (name) => `Ім'я "${name}" вже зайняте.`,
  roomFull: (max) => `Кімната заповнена (макс. ${max}).`,
  joinError: "Не вдалося приєднатись до кімнати. Спробуй ще раз.",
  roomClosed: "Кімнату закрито або час очікування вийшов.",
  hostDissolved: "Хост розпустив кімнату.",
  removedFromRoom: "Тебе немає у списку гравців цієї кімнати.",
  kickedFromRoom: "Тебе видалено з кімнати.",
  lobbyExpired: "Час очікування в лобі вийшов. Кімнату видалено.",
  allPlayersLeft: "Всі гравці вийшли. Гру завершено.",
};

function isOnlineNow() {
  return typeof navigator === "undefined" || navigator.onLine;
}

function parseTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function defaultCreatePlayer(name) {
  return { name };
}

function defaultCreateInitialState() {
  return {};
}

function defaultOnPlayerJoin(state, newPlayer) {
  return {
    ...state,
    players: [...(state.players || []), newPlayer],
  };
}

function defaultOnPlayerLeave(state, playerName) {
  return {
    ...state,
    players: (state.players || []).filter((p) => p.name !== playerName),
  };
}

function defaultIsPlayerInRoom(state, playerName) {
  return Boolean(state?.players?.some((p) => p.name === playerName));
}

function defaultGetActivePlayerCount(state) {
  return Array.isArray(state?.players) ? state.players.length : 0;
}

/**
 * Генерує надійний код кімнати фіксованої довжини без неоднозначних символів (I, O, 0, 1).
 */
export function generateRoomCode(length = 4, alphabet = DEFAULT_CODE_ALPHABET) {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

/**
 * Універсальний конфігурований хук для мультиплеєрної кімнати.
 *
 * @param {string} gameSlug — slug гри з src/games/registry.js
 * @param {object} [options]
 * @param {number} [options.minPlayers=2]
 * @param {number|null} [options.maxPlayers=10]
 * @param {number|null} [options.lobbyTtlMs=600000]
 * @param {number|null} [options.heartbeatMs=300000]
 * @param {number|null} [options.staleRoomTtlMs=7200000]
 * @param {boolean} [options.autoCloseOnSinglePlayer=true]
 * @param {boolean} [options.allowMidGameJoin=false]
 * @param {number} [options.codeLength=4]
 * @param {string} [options.codeAlphabet="ABCDEFGHJKLMNPQRSTUVWXYZ"]
 * @param {(name: string) => object} [options.createPlayer]
 * @param {(hostName: string) => object} [options.createInitialState]
 * @param {(state: object, newPlayer: object, name: string) => object} [options.onPlayerJoin]
 * @param {(state: object, name: string) => object|null} [options.onPlayerLeave]
 * @param {(state: object, name: string) => boolean} [options.isPlayerInRoom]
 * @param {(state: object) => number} [options.getActivePlayerCount]
 * @param {boolean} [options.clearNameOnReset=false]
 * @param {object} [options.messages]
 */
export function useMultiplayerRoom(gameSlug, options = {}) {
  const {
    minPlayers = 2,
    maxPlayers = 10,
    lobbyTtlMs = DEFAULT_LOBBY_TTL_MS,
    heartbeatMs = DEFAULT_HEARTBEAT_MS,
    staleRoomTtlMs = DEFAULT_STALE_ROOM_TTL_MS,
    autoCloseOnSinglePlayer = true,
    allowMidGameJoin = false,
    codeLength = 4,
    codeAlphabet = DEFAULT_CODE_ALPHABET,
    createPlayer = defaultCreatePlayer,
    createInitialState = defaultCreateInitialState,
    onPlayerJoin = defaultOnPlayerJoin,
    onPlayerLeave = defaultOnPlayerLeave,
    isPlayerInRoom = defaultIsPlayerInRoom,
    getActivePlayerCount = defaultGetActivePlayerCount,
    clearNameOnReset = false,
    messages = {},
  } = options;

  // Зберігаємо динамічні колбеки/опції в ref, щоб інлайн-функції з ігор не перепідписували Realtime
  const configRef = useRef(null);
  configRef.current = {
    minPlayers,
    maxPlayers,
    lobbyTtlMs,
    heartbeatMs,
    staleRoomTtlMs,
    autoCloseOnSinglePlayer,
    allowMidGameJoin,
    codeLength,
    codeAlphabet,
    createPlayer,
    createInitialState,
    onPlayerJoin,
    onPlayerLeave,
    isPlayerInRoom,
    getActivePlayerCount,
    clearNameOnReset,
    messages: { ...DEFAULT_MESSAGES, ...messages },
  };

  const [savedSession] = useState(() => loadRoomSession(gameSlug));
  const [roomCode, setRoomCode] = useState(() => savedSession?.roomCode || "");
  const [playerName, setPlayerName] = useState(() => savedSession?.playerName || "");
  const [gameState, setGameState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [connStatus, setConnStatus] = useState(() =>
    isOnlineNow() ? "connected" : "offline"
  );
  const [reconnectTick, setReconnectTick] = useState(0);

  const busyRef = useRef(false);
  const hiddenAtRef = useRef(null);
  const connStatusRef = useRef(connStatus);
  useEffect(() => {
    connStatusRef.current = connStatus;
  }, [connStatus]);

  const isHost = Boolean(gameState && gameState.host === playerName);
  const inRoom = Boolean(roomCode);

  const resetLocalRoom = useCallback(
    (message = "") => {
      clearRoomSession(gameSlug);
      setRoomCode("");
      if (configRef.current.clearNameOnReset) {
        setPlayerName("");
      }
      setGameState(null);
      setConnStatus(isOnlineNow() ? "connected" : "offline");
      setError(message);
    },
    [gameSlug]
  );

  // ── Синхронізація актуального стану з БД ───────────────────────────────────
  const syncRoom = useCallback(async () => {
    if (!roomCode) return;
    if (!supabase) {
      setError(configRef.current.messages.noConfig);
      return;
    }
    if (!isOnlineNow()) {
      setConnStatus("offline");
      return;
    }

    try {
      const { data, error: fetchError } = await supabase
        .from("rooms")
        .select("state")
        .eq("code", roomCode)
        .eq("game", gameSlug)
        .single();

      if (fetchError) {
        // PGRST116 — рядка немає в БД (кімнату закрито).
        // Мережеві збої НЕ скидають сесію — чекаємо відновлення зв'язку.
        if (fetchError.code === "PGRST116") {
          resetLocalRoom(configRef.current.messages.roomClosed);
        } else {
          setConnStatus("reconnecting");
        }
        return;
      }

      if (!data?.state || data.state.phase === "deleted") {
        resetLocalRoom(configRef.current.messages.hostDissolved);
        return;
      }

      if (!configRef.current.isPlayerInRoom(data.state, playerName)) {
        resetLocalRoom(configRef.current.messages.removedFromRoom);
        return;
      }

      setGameState(data.state);
      setConnStatus("connected");
    } catch {
      setConnStatus(isOnlineNow() ? "reconnecting" : "offline");
    }
  }, [roomCode, gameSlug, playerName, resetLocalRoom]);

  const forceReconnect = useCallback(() => {
    setConnStatus(isOnlineNow() ? "reconnecting" : "offline");
    syncRoom();
    setReconnectTick((t) => t + 1);
  }, [syncRoom]);

  // ── Збереження сесії (localStorage + cookie fallback) ──────────────────────
  useEffect(() => {
    if (roomCode && playerName) {
      saveRoomSession(gameSlug, { roomCode, playerName });
    }
  }, [gameSlug, roomCode, playerName]);

  // ── 1. Підписка на Realtime із автоперепідключенням ────────────────────────
  useEffect(() => {
    if (!roomCode || !supabase) return;

    let isActive = true;
    let retryTimer = null;

    syncRoom();

    const channel = supabase
      .channel(`${gameSlug}:${roomCode}:${reconnectTick}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `code=eq.${roomCode}` },
        (payload) => {
          if (!isActive) return;

          if (
            payload.eventType === "DELETE" ||
            (payload.eventType === "UPDATE" && payload.new?.state?.phase === "deleted")
          ) {
            resetLocalRoom(configRef.current.messages.hostDissolved);
            return;
          }

          if (payload.eventType === "UPDATE" && payload.new?.state) {
            const nextState = payload.new.state;
            if (!configRef.current.isPlayerInRoom(nextState, playerName)) {
              resetLocalRoom(configRef.current.messages.kickedFromRoom);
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
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setConnStatus(isOnlineNow() ? "reconnecting" : "offline");
          if (isOnlineNow()) {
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
  }, [gameSlug, roomCode, playerName, reconnectTick, syncRoom, resetLocalRoom]);

  // ── 2. Стійкість на смартфонах (згортання, мережа, iOS bfcache) ────────────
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

  // ── 3. Резервний polling під час перепідключення ───────────────────────────
  useEffect(() => {
    if (!roomCode || connStatus === "connected") return;
    const pollId = setInterval(() => {
      if (document.visibilityState === "visible" && isOnlineNow()) {
        syncRoom();
      }
    }, 5000);
    return () => clearInterval(pollId);
  }, [roomCode, connStatus, syncRoom]);

  // ── 4. Автовидалення неактивного лобі за lobbyExpiresAt (хост) ─────────────
  const lobbyExpiresAtRaw = gameState?.lobbyExpiresAt;
  const currentPhase = gameState?.phase;

  useEffect(() => {
    if (!isHost || !roomCode || !supabase || currentPhase !== "lobby") return;
    const ttl = configRef.current.lobbyTtlMs;
    const parsedExpiry = parseTimestamp(lobbyExpiresAtRaw);
    if (!parsedExpiry && (!ttl || ttl <= 0)) return;

    const expiresAt = parsedExpiry ?? Date.now() + ttl;
    const remainingMs = Math.max(0, expiresAt - Date.now());

    const timerId = setTimeout(() => {
      supabase
        .from("rooms")
        .update({ state: { phase: "deleted" } })
        .eq("code", roomCode)
        .then(
          () => supabase.from("rooms").delete().eq("code", roomCode),
          () => {}
        )
        .then(
          () => resetLocalRoom(configRef.current.messages.lobbyExpired),
          () => resetLocalRoom(configRef.current.messages.lobbyExpired)
        );
    }, remainingMs);

    return () => clearTimeout(timerId);
  }, [isHost, roomCode, currentPhase, lobbyExpiresAtRaw, resetLocalRoom]);

  // ── 5. Heartbeat хоста (підтримка updated_at для довгих ігор) ──────────────
  useEffect(() => {
    if (!isHost || !roomCode || !supabase || !heartbeatMs || heartbeatMs <= 0) return;

    const id = setInterval(() => {
      if (document.visibilityState === "visible" && isOnlineNow()) {
        supabase
          .from("rooms")
          .update({ updated_at: new Date().toISOString() })
          .eq("code", roomCode)
          .then(() => {}, () => {});
      }
    }, heartbeatMs);

    return () => clearInterval(id);
  }, [isHost, roomCode, heartbeatMs]);

  // ── 6. Автозавершення гри, якщо залишився ≤ 1 активний гравець ─────────────
  useEffect(() => {
    if (!autoCloseOnSinglePlayer || !roomCode || !gameState || gameState.phase === "lobby") {
      return;
    }
    const activeCount = configRef.current.getActivePlayerCount(gameState);
    if (activeCount <= 1) {
      if (isHost && supabase) {
        supabase
          .from("rooms")
          .update({ state: { phase: "deleted" } })
          .eq("code", roomCode)
          .then(
            () => supabase.from("rooms").delete().eq("code", roomCode),
            () => {}
          )
          .then(() => {}, () => {});
      }
      resetLocalRoom(configRef.current.messages.allPlayersLeft);
    }
  }, [autoCloseOnSinglePlayer, roomCode, gameState, isHost, resetLocalRoom]);

  // ── Оновлення стану в БД ───────────────────────────────────────────────────
  const updateRoom = useCallback(
    async (newState) => {
      if (!roomCode || !supabase) return false;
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
        setConnStatus(isOnlineNow() ? "reconnecting" : "offline");
        return false;
      }
    },
    [roomCode]
  );

  // ── Стійке часткове оновлення JSONB (захист від паралельних записів) ───────
  const patchRoom = useCallback(
    async (updater, patchOptions = {}) => {
      if (!roomCode || !supabase || typeof updater !== "function") return false;
      const { verify, maxAttempts = 3, verifyDelayMs = 320 } = patchOptions;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const { data, error: readErr } = await supabase
            .from("rooms")
            .select("state")
            .eq("code", roomCode)
            .eq("game", gameSlug)
            .single();

          if (readErr || !data?.state) return false;

          const nextState = updater(data.state);
          if (!nextState) return false;

          const { error: writeErr } = await supabase
            .from("rooms")
            .update({ state: nextState, updated_at: new Date().toISOString() })
            .eq("code", roomCode);

          if (writeErr) continue;
          setGameState(nextState);

          if (typeof verify !== "function") {
            return true;
          }

          await new Promise((resolve) => setTimeout(resolve, verifyDelayMs));
          const { data: checkData } = await supabase
            .from("rooms")
            .select("state")
            .eq("code", roomCode)
            .eq("game", gameSlug)
            .single();

          if (!checkData?.state || verify(checkData.state, nextState)) {
            return true;
          }
        } catch {
          setConnStatus(isOnlineNow() ? "reconnecting" : "offline");
          return false;
        }
      }
      return false;
    },
    [roomCode, gameSlug]
  );

  // ── Хост: створити кімнату ─────────────────────────────────────────────────
  const createRoom = useCallback(
    async (nameOverride, extraInitialState) => {
      const cfg = configRef.current;
      const rawName = typeof nameOverride === "string" ? nameOverride : playerName;
      const name = String(rawName || "").trim();
      if (busyRef.current) return { ok: false };
      if (!name) {
        setError(cfg.messages.missingName);
        return { ok: false, error: cfg.messages.missingName };
      }

      if (!supabase) {
        setError(cfg.messages.noConfig);
        return { ok: false, error: cfg.messages.noConfig };
      }

      setError("");
      busyRef.current = true;
      setBusy(true);

      if (cfg.staleRoomTtlMs && cfg.staleRoomTtlMs > 0) {
        cleanupStaleRooms(supabase, gameSlug, cfg.staleRoomTtlMs);
      }

      const code = generateRoomCode(cfg.codeLength, cfg.codeAlphabet);
      const customState = cfg.createInitialState(name) || {};
      const baseState = {
        phase: "lobby",
        host: name,
        players: [cfg.createPlayer(name)],
        ...(cfg.lobbyTtlMs && cfg.lobbyTtlMs > 0
          ? { lobbyExpiresAt: Date.now() + cfg.lobbyTtlMs }
          : {}),
        ...customState,
        ...(extraInitialState || {}),
      };

      try {
        const { error: insertError } = await supabase
          .from("rooms")
          .insert({ code, game: gameSlug, state: baseState });

        if (insertError) {
          setError(cfg.messages.createError);
          return { ok: false, error: cfg.messages.createError };
        }

        saveRoomSession(gameSlug, { roomCode: code, playerName: name });
        setPlayerName(name);
        setRoomCode(code);
        setGameState(baseState);
        setConnStatus("connected");
        return { ok: true, code, state: baseState };
      } catch {
        setError(cfg.messages.networkError);
        return { ok: false, error: cfg.messages.networkError };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [gameSlug, playerName]
  );

  // ── Гравець: приєднатись до кімнати ────────────────────────────────────────
  const joinRoom = useCallback(
    async (nameOverride, codeOverride) => {
      const cfg = configRef.current;
      const rawName = typeof nameOverride === "string" ? nameOverride : playerName;
      const name = String(rawName || "").trim();
      const code = String(typeof codeOverride === "string" ? codeOverride : "").trim().toUpperCase();
      if (busyRef.current) return { ok: false };
      if (!name) {
        setError(cfg.messages.missingName);
        return { ok: false, error: cfg.messages.missingName };
      }
      if (code.length < cfg.codeLength) {
        const msg =
          typeof cfg.messages.invalidCode === "function"
            ? cfg.messages.invalidCode(cfg.codeLength)
            : cfg.messages.invalidCode;
        setError(msg);
        return { ok: false, error: msg };
      }

      if (!supabase) {
        setError(cfg.messages.noConfig);
        return { ok: false, error: cfg.messages.noConfig };
      }

      setError("");
      busyRef.current = true;
      setBusy(true);

      try {
        const { data, error: selectErr } = await supabase
          .from("rooms")
          .select("state")
          .eq("code", code)
          .eq("game", gameSlug)
          .single();

        if (selectErr || !data?.state || data.state.phase === "deleted") {
          setError(cfg.messages.roomNotFound);
          return { ok: false, error: cfg.messages.roomNotFound };
        }

        if (!cfg.allowMidGameJoin && data.state.phase !== "lobby") {
          setError(cfg.messages.gameAlreadyStarted);
          return { ok: false, error: cfg.messages.gameAlreadyStarted };
        }

        if (data.state.players?.some((p) => p.name === name)) {
          const msg =
            typeof cfg.messages.nameTaken === "function"
              ? cfg.messages.nameTaken(name)
              : cfg.messages.nameTaken;
          setError(msg);
          return { ok: false, error: msg };
        }

        const limit = cfg.maxPlayers;
        if (
          typeof limit === "number" &&
          Number.isFinite(limit) &&
          limit > 0 &&
          (data.state.players?.length || 0) >= limit
        ) {
          const msg =
            typeof cfg.messages.roomFull === "function"
              ? cfg.messages.roomFull(limit)
              : cfg.messages.roomFull;
          setError(msg);
          return { ok: false, error: msg };
        }

        const newPlayer = cfg.createPlayer(name);
        const newState = cfg.onPlayerJoin(data.state, newPlayer, name);

        const { error: updateErr } = await supabase
          .from("rooms")
          .update({ state: newState, updated_at: new Date().toISOString() })
          .eq("code", code);

        if (updateErr) {
          setError(cfg.messages.joinError);
          return { ok: false, error: cfg.messages.joinError };
        }

        saveRoomSession(gameSlug, { roomCode: code, playerName: name });
        setPlayerName(name);
        setRoomCode(code);
        setGameState(newState);
        setConnStatus("connected");
        return { ok: true, code, state: newState };
      } catch {
        setError(cfg.messages.networkError);
        return { ok: false, error: cfg.messages.networkError };
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [gameSlug, playerName]
  );

  // ── Вихід / розпуск кімнати ────────────────────────────────────────────────
  const leaveRoom = useCallback(async () => {
    if (!roomCode) return;
    const codeToLeave = roomCode;
    const stateSnapshot = gameState;
    const hostLeaving = isHost;
    const leavingName = playerName;

    // Одразу чистимо локальну сесію, щоб гравець не перепідключився під час запиту
    resetLocalRoom();

    if (!supabase) return;

    try {
      if (hostLeaving) {
        await supabase
          .from("rooms")
          .update({ state: { phase: "deleted" } })
          .eq("code", codeToLeave);
        await supabase.from("rooms").delete().eq("code", codeToLeave);
      } else {
        const { data } = await supabase
          .from("rooms")
          .select("state")
          .eq("code", codeToLeave)
          .eq("game", gameSlug)
          .single();

        const baseState =
          data?.state && data.state.phase !== "deleted" ? data.state : stateSnapshot;

        if (baseState?.players) {
          const nextState = configRef.current.onPlayerLeave(baseState, leavingName);
          if (nextState) {
            await supabase
              .from("rooms")
              .update({ state: nextState, updated_at: new Date().toISOString() })
              .eq("code", codeToLeave);
          }
        }
      }
    } catch {
      // Локальну сесію вже очищено
    }
  }, [roomCode, gameState, isHost, playerName, gameSlug, resetLocalRoom]);

  return {
    roomCode,
    playerName,
    setPlayerName,
    gameState,
    setGameState,
    isHost,
    inRoom,
    minPlayers,
    maxPlayers,
    codeLength,
    codeAlphabet,
    busy,
    error,
    setError,
    connStatus,
    createRoom,
    joinRoom,
    leaveRoom,
    updateRoom,
    patchRoom,
    syncRoom,
    forceReconnect,
    resetLocalRoom,
  };
}

