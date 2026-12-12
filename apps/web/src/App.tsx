import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Button, CurrencyPill, Toast } from "@mahjong/ui";
import { t } from "@mahjong/i18n";
import {
  advancePracticeBotTurn,
  createMatchState,
  createPracticeMatch,
  createTutorialMatch,
  riichi,
  resolveMatchAction,
  resolveNextBotTurn,
  practiceToMatchView,
  resolvePracticeAction,
  type MatchState,
  type PracticeMatchState,
} from "@mahjong/game-core";
import type {
  DailyMission,
  DailyReward,
  LocaleCode,
  MatchIntent,
  MatchResult,
  MatchView,
  Route,
  RoomLobbyState,
  TableConfig,
  Wallet,
} from "@mahjong/shared-types";

import {
  catalog,
  dailyMissions,
  dailyRewards,
  dailyStreakDays,
  defaultTableConfig,
  initialMatchView,
  mockAuditReplayEvents,
  lobby as baseLobby,
  profile,
  publicTables,
  result,
  wallet as initialWallet,
} from "./mock/mockData";
import { createPracticeRoom, createRoom } from "./mock/mockGameRoom";

import { matchStateToResult, matchStateToView } from "./mock/matchEngineAdapter";
import { chooseRiichiBotDiscard, createRiichiTutorialState, resolveRiichiTutorialAction, riichiHanchanToResult, riichiStateToResult, riichiStateToView } from "./mock/riichiEngineAdapter";
import { resultFromPractice } from "./mock/practiceResult";
import { loadStoredLocale, saveStoredLocale } from "./localeStorage";
import { loadStoredWallet, saveStoredWallet } from "./walletStorage";
import { loadOrCreatePlayerId } from "./playerIdentityStorage";
import {
  buyCatalogItem as buyCatalogItemFromBackend,
  createTelegramStarsInvoice,
  type MonetizationStatus,

  claimDailyReward as claimDailyRewardFromBackend,
  claimMission as claimMissionFromBackend,
  getCatalog as getBackendCatalog,
  getWallet as getBackendWallet,
  getDailyMissions as getDailyMissionsFromBackend,
  rewardAd as rewardAdFromBackend,
  recordMissionProgress as recordMissionProgressFromBackend,
  spinWheel as spinWheelFromBackend,
} from "./economy/economyClient";
import {
  createLanRoom,
  defaultLanApiBase,
  getLanHealth,
  getLanRoom,
  joinDiscordActivityRoom,
  joinLanRoom,
  leaveLanRoom,
  rematchLanRoom,
  startLanMatch,
  submitLanAction,
  type LanSession,
} from "./lan/lanClient";
import { connectRoomSocket, type RoomSocket } from "./lan/roomSocket";
import { authRedirectUrl } from "./auth/authRedirect";
import { getAuthToken } from "./auth/authToken";
import {
  initSupabaseAuth,
  restartSupabaseGuest,
  sendSupabaseMagicLink,
  signOutSupabaseSession,
  type AuthProfile,
} from "./auth/initSupabaseAuth";
import { clearStoredLanSession, loadStoredLanSession, saveStoredLanSession } from "./lan/lanSessionStorage";
import {
  authenticateDiscordActivity,
  connectDiscordActivity,
  discordActivityUnavailable,
  type DiscordActivityState,
} from "./discord/discordActivity";
import {
  connectTelegramMiniApp,
  openTelegramInvoice,
  telegramMiniAppUnavailable,
  type TelegramMiniAppState,
} from "./telegram/telegramMiniApp";


type AuthStatus = "checking" | "guest" | "signed-in" | "offline" | "error";

function profileToAuthStatus(authProfile: AuthProfile | null): AuthStatus {
  return authProfile ? authProfile.status : "offline";
}

const HomeLobby = lazy(() => import("./screens/HomeLobby").then((module) => ({ default: module.HomeLobby })));
const PlayTablesHub = lazy(() => import("./screens/PlayTablesHub").then((module) => ({ default: module.PlayTablesHub })));
const CreateTable = lazy(() => import("./screens/CreateTable").then((module) => ({ default: module.CreateTable })));
const WaitingRoom = lazy(() => import("./screens/WaitingRoom").then((module) => ({ default: module.WaitingRoom })));
const InMatch = lazy(() => import("./screens/InMatch").then((module) => ({ default: module.InMatch })));
const Result = lazy(() => import("./screens/Result").then((module) => ({ default: module.Result })));
const Shop = lazy(() => import("./screens/Shop").then((module) => ({ default: module.Shop })));
const DailyRewards = lazy(() => import("./screens/DailyRewards").then((module) => ({ default: module.DailyRewards })));
const Settings = lazy(() => import("./screens/Settings").then((module) => ({ default: module.Settings })));
const AuditReplayViewer = lazy(() => import("./screens/AuditReplayViewer").then((module) => ({ default: module.AuditReplayViewer })));
const defaultMonetizationStatus: MonetizationStatus = {
  telegramStars: false,
  discordSkus: false,
  stripeCheckout: false,
  rewardedAds: false,
  enabledGemProviders: [],
};

const navItems: Array<{ route: Route; labelKey: string }> = [
  { route: "home", labelKey: "nav.lobby" },
  { route: "play", labelKey: "nav.tables" },
  { route: "shop", labelKey: "nav.shop" },
  { route: "daily", labelKey: "nav.daily" },
  { route: "settings", labelKey: "nav.settings" },
];

export function App() {
  const [route, setRoute] = useState<Route>("home");
  const [localPlayerId] = useState(() =>
    typeof window === "undefined" ? profile.userId : loadOrCreatePlayerId(window.localStorage),
  );
  const [wallet, setWallet] = useState<Wallet>(() =>
    typeof window === "undefined" ? initialWallet : loadStoredWallet(window.localStorage, localPlayerId) ?? initialWallet,
  );
  // Once Supabase auth resolves, the authenticated profile is the real identity
  // (the server derives it from the verified JWT). Until then we use the local id.
  const [authProfile, setAuthProfile] = useState<AuthProfile | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [authError, setAuthError] = useState<string | null>(null);
  const playerId = authProfile?.userId ?? localPlayerId;
  const [locale, setLocale] = useState<LocaleCode>(() =>
    typeof window === "undefined" ? "en" : loadStoredLocale(window.localStorage) ?? "en",
  );
  const [tableConfig, setTableConfig] = useState<TableConfig>(defaultTableConfig);
  const [room, setRoom] = useState<RoomLobbyState>(baseLobby);
  const [matchView, setMatchView] = useState<MatchView>(initialMatchView);
  const [matchEngineState, setMatchEngineState] = useState<MatchState | null>(null);
  const [riichiEngineState, setRiichiEngineState] = useState<riichi.RiichiMatchState | null>(null);
  const [currentResult, setCurrentResult] = useState<MatchResult>(result);
  const [practiceState, setPracticeState] = useState<PracticeMatchState | null>(null);
  const [isPractice, setIsPractice] = useState(false);
  const [practiceMode, setPracticeMode] = useState<"ai" | "tutorial" | null>(null);
  const [tutorialRuleset, setTutorialRuleset] = useState<"hongkong" | "riichi" | null>(null);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [rewards, setRewards] = useState<DailyReward[]>(dailyRewards);
  const [missions, setMissions] = useState<DailyMission[]>(dailyMissions);
  const [dailyClaimed, setDailyClaimed] = useState(false);
  const [dailyBonusClaims, setDailyBonusClaims] = useState(0);
  const [dailySpinUsed, setDailySpinUsed] = useState(false);
  const [showGuestRewardPrompt, setShowGuestRewardPrompt] = useState(false);
  const [shopCatalog, setShopCatalog] = useState(catalog);
  const [monetization, setMonetization] = useState<MonetizationStatus>(defaultMonetizationStatus);
  const [toast, setToast] = useState<string | null>(null);
  const [lanApiBase] = useState(() => defaultLanApiBase());
  const [lanSession, setLanSession] = useState<LanSession | null>(null);
  const [lanEventLog, setLanEventLog] = useState<string[] | null>(null);
  const [lanAuditMessages, setLanAuditMessages] = useState<string[] | null>(null);
  const [lanWebUrl, setLanWebUrl] = useState<string | null>(null);
  const [discordActivity, setDiscordActivity] = useState<DiscordActivityState>(discordActivityUnavailable);
  const [telegramMiniApp, setTelegramMiniApp] = useState<TelegramMiniAppState>(telegramMiniAppUnavailable);
  const practiceStateRef = useRef<PracticeMatchState | null>(null);
  const matchEngineStateRef = useRef<MatchState | null>(null);
  const riichiEngineStateRef = useRef<riichi.RiichiMatchState | null>(null);

  const activeProfile = useMemo(
    () =>
      discordActivity.user
        ? {
            ...profile,
            userId: playerId,
            displayName: discordActivity.user.displayName,
            avatar: discordActivity.user.avatar,
            locale,
          }
        : telegramMiniApp.user
          ? {
              ...profile,
              userId: playerId,
              displayName: telegramMiniApp.user.displayName,
              avatar: telegramMiniApp.user.avatar,
              locale,
            }
          : { ...profile, userId: playerId, locale },
    [discordActivity.user, locale, playerId, telegramMiniApp.user],
  );

  function applyAuthProfile(nextProfile: AuthProfile | null) {
    setAuthProfile(nextProfile);
    setAuthStatus(profileToAuthStatus(nextProfile));
    setAuthError(null);
  }

  // Boot Supabase auth (anonymous sign-in) so API calls carry a verified bearer
  // token. The server enforces JWT identity in production; this makes the client
  // actually authenticate. Falls back to the local id when env is unconfigured.
  useEffect(() => {
    let cancelled = false;
    initSupabaseAuth((nextProfile) => {
      if (!cancelled) {
        applyAuthProfile(nextProfile);
      }
    })
      .then(({ profile: nextProfile, error }) => {
        if (!cancelled) {
          if (nextProfile) {
            applyAuthProfile(nextProfile);
          } else {
            setAuthProfile(null);
            setAuthStatus(error ? "error" : "offline");
            setAuthError(error ?? null);
          }
        }
        if (error) {
          console.warn(`[auth] ${error}`);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setAuthStatus("error");
          setAuthError(error instanceof Error ? error.message : "Auth init failed");
        }
        console.warn("[auth] init failed", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function commitPracticeState(nextPractice: PracticeMatchState) {
    practiceStateRef.current = nextPractice;
    setPracticeState(nextPractice);
    setMatchView(practiceToMatchView(nextPractice));
  }

  function commitMatchState(nextMatch: MatchState, config: TableConfig) {
    matchEngineStateRef.current = nextMatch;
    setMatchEngineState(nextMatch);
    setMatchView(matchStateToView(nextMatch, config));
  }

  function commitRiichiState(nextMatch: riichi.RiichiMatchState, config: TableConfig) {
    riichiEngineStateRef.current = nextMatch;
    setRiichiEngineState(nextMatch);
    setMatchView(riichiStateToView(nextMatch, config.tableType));
  }

  function settleCompletedRiichiState(completedMatch: riichi.RiichiMatchState) {
    const handResult = riichiStateToResult(completedMatch);
    recordCompletedHandMissions(handResult);

    const advancedMatch = riichi.advanceCompletedRiichiHand(completedMatch);
    commitRiichiState(advancedMatch, tableConfig);

    if (advancedMatch.phase === "complete") {
      const hanchanResult = riichiHanchanToResult(advancedMatch);
      setCurrentResult(hanchanResult);
      window.setTimeout(() => setRoute("result"), 500);
      return;
    }

    showToast("Riichi hand settled. Next hand started.");
  }

  function clearPracticeState() {
    practiceStateRef.current = null;
    setPracticeState(null);
  }

  function clearMatchState() {
    matchEngineStateRef.current = null;
    setMatchEngineState(null);
  }

  function clearRiichiState() {
    riichiEngineStateRef.current = null;
    setRiichiEngineState(null);
  }

  function rememberLanSession(session: LanSession | null) {
    setLanSession(session);
    if (typeof window === "undefined") {
      return;
    }
    if (session) {
      saveStoredLanSession(window.localStorage, session);
      return;
    }
    clearStoredLanSession(window.localStorage);
  }

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    saveStoredWallet(window.localStorage, wallet, playerId);
  }, [playerId, wallet]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    saveStoredLocale(window.localStorage, locale);
  }, [locale]);

  useEffect(() => {
    if (
      !isPractice ||
      !practiceState ||
      practiceState.kind !== "ai" ||
      practiceState.phase !== "playing" ||
      practiceState.claimOffer ||
      practiceState.pendingBotSeats.length === 0
    ) {
      return;
    }

    const botTimer = window.setTimeout(() => {
      const currentPractice = practiceStateRef.current;
      if (
        !currentPractice ||
        currentPractice.kind !== "ai" ||
        currentPractice.phase !== "playing" ||
        currentPractice.claimOffer ||
        currentPractice.pendingBotSeats.length === 0
      ) {
        return;
      }

      const nextPractice = advancePracticeBotTurn(currentPractice);
      commitPracticeState(nextPractice);
      if (nextPractice.phase === "complete") {
        const finishedResult = resultFromPractice(nextPractice);
        setCurrentResult(finishedResult);
        recordCompletedHandMissions(finishedResult);
        window.setTimeout(() => setRoute("result"), 500);
      }
    }, 950);

    return () => window.clearTimeout(botTimer);
  }, [isPractice, practiceState]);

  useEffect(() => {
    const botOnlyClaimWindow =
      !!matchEngineState?.claimWindow && matchEngineState.claimWindow.offers.every((offer) => offer.seat !== 0);
    if (
      isPractice ||
      !matchEngineState ||
      matchEngineState.phase !== "playing" ||
      (!botOnlyClaimWindow && !matchEngineState.players[matchEngineState.turnSeat].isBot)
    ) {
      return;
    }

    const botTimer = window.setTimeout(() => {
      const currentMatch = matchEngineStateRef.current;
      const currentBotOnlyClaimWindow =
        !!currentMatch?.claimWindow && currentMatch.claimWindow.offers.every((offer) => offer.seat !== 0);
      if (
        !currentMatch ||
        currentMatch.phase !== "playing" ||
        (!currentBotOnlyClaimWindow && !currentMatch.players[currentMatch.turnSeat].isBot)
      ) {
        return;
      }

      const nextMatch = resolveNextBotTurn(currentMatch);
      commitMatchState(nextMatch, tableConfig);
      if (nextMatch.phase === "complete") {
        const finishedResult = matchStateToResult(nextMatch, tableConfig.tableType);
        setCurrentResult(finishedResult);
        recordCompletedHandMissions(finishedResult);
        window.setTimeout(() => setRoute("result"), 500);
      }
    }, 950);

    return () => window.clearTimeout(botTimer);
  }, [isPractice, matchEngineState, tableConfig]);

  useEffect(() => {
    if (
      isPractice ||
      !riichiEngineState ||
      riichiEngineState.phase !== "playing" ||
      !!riichiEngineState.claimWindow ||
      !riichiEngineState.players[riichiEngineState.turnSeat].isBot
    ) {
      return;
    }

    const botTimer = window.setTimeout(() => {
      const currentMatch = riichiEngineStateRef.current;
      if (!currentMatch || currentMatch.phase !== "playing" || currentMatch.claimWindow || !currentMatch.players[currentMatch.turnSeat].isBot) {
        return;
      }

      const discard = chooseRiichiBotDiscard(currentMatch);
      if (!discard) {
        return;
      }
      const nextMatch = riichi.resolveRiichiAction(currentMatch, { seat: currentMatch.turnSeat, type: "discard", tile: discard });
      if (nextMatch.phase === "complete") {
        settleCompletedRiichiState(nextMatch);
        return;
      }
      commitRiichiState(nextMatch, tableConfig);
    }, 950);

    return () => window.clearTimeout(botTimer);
  }, [isPractice, riichiEngineState, tableConfig]);

  useEffect(() => {
    setDiscordActivity((state) => (state.status === "unavailable" ? { ...state, status: "connecting" } : state));
    connectDiscordActivity().then(setDiscordActivity);
  }, []);

  useEffect(() => {
    setTelegramMiniApp(connectTelegramMiniApp());
  }, []);

  useEffect(() => {
    getLanHealth(lanApiBase)
      .then((health) => {
        const fallbackUrl = typeof window === "undefined" ? null : window.location.origin;
        const networkUrl = health.webUrls?.find((url) => !url.includes("127.0.0.1")) ?? health.webUrls?.[0] ?? fallbackUrl;
        setLanWebUrl(networkUrl);
      })
      .catch(() => setLanWebUrl(typeof window === "undefined" ? null : window.location.origin));
  }, [lanApiBase]);

  useEffect(() => {
    getBackendCatalog(lanApiBase)
      .then((items) => {
        const disabledGemPacks = catalog.filter((item) => item.kind === "gem-pack");
        const visibleGemPacks = items.gemPacks.length > 0 ? items.gemPacks : disabledGemPacks;
        setMonetization(items.monetization ?? defaultMonetizationStatus);
        setShopCatalog([...visibleGemPacks, ...items.coinPacks, ...items.cosmetics]);
      })
      .catch(() => undefined);
  }, [lanApiBase]);

  useEffect(() => {
    if (!authProfile) {
      return;
    }

    getBackendWallet(lanApiBase, authProfile.userId)
      .then(setWallet)
      .catch(() => undefined);
    getDailyMissionsFromBackend(lanApiBase, authProfile.userId)
      .then(setMissions)
      .catch(() => undefined);
  }, [authProfile, lanApiBase]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const stored = loadStoredLanSession(window.localStorage);
    if (!stored) {
      return;
    }

    getLanRoom(lanApiBase, stored)
      .then((snapshot) => {
        rememberLanSession(stored);
        syncLanSnapshot(snapshot);
        setRoute(snapshot.phase === "waiting" ? "waiting" : snapshot.phase === "complete" ? "result" : "match");
        showToast(`Reconnected to room ${stored.roomCode}.`);
      })
      .catch(() => {
        clearStoredLanSession(window.localStorage);
      });
  }, [lanApiBase]);

  useEffect(() => {
    if (!lanSession) {
      return;
    }

    let cancelled = false;
    let socketOpen = false;
    let socket: RoomSocket | null = null;

    const refresh = () =>
      getLanRoom(lanApiBase, lanSession)
        .then((snapshot) => {
          if (!cancelled) {
            syncLanSnapshot(snapshot);
          }
        })
        .catch(() => undefined);

    // Primary realtime channel: the server pushes authoritative snapshots over a
    // WebSocket. HTTP polling stays only as a fallback while the socket is down.
    try {
      socket = connectRoomSocket(lanApiBase, lanSession, {
        onOpen: () => {
          socketOpen = true;
        },
        onSnapshot: (snapshot) => {
          if (!cancelled) {
            syncLanSnapshot(snapshot);
          }
        },
        onClose: () => {
          socketOpen = false;
        },
        onError: () => {
          socketOpen = false;
        },
      });
    } catch {
      socket = null;
    }

    const poll = window.setInterval(() => {
      if (!socketOpen) {
        void refresh();
      }
    }, 1500);
    void refresh();

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      socket?.close();
    };
  }, [lanApiBase, lanSession]);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }

  function onlineRoomAuthMessage(): string | null {
    if (getAuthToken()) return null;
    if (authStatus === "checking") return "Account session is still starting. Please wait a moment, then try again.";
    return authError ?? "Create or restore an account session before joining online rooms.";
  }

  async function ensureOnlineRoomAuth(turnstileToken?: string): Promise<boolean> {
    if (getAuthToken()) return true;
    if (authStatus === "checking") {
      showToast("Account session is still starting. Please wait a moment, then try again.");
      return false;
    }

    setAuthStatus("checking");
    const result = await restartSupabaseGuest(applyAuthProfile, turnstileToken);
    if (result.profile && getAuthToken()) {
      return true;
    }

    setAuthStatus(result.error ? "error" : "offline");
    setAuthError(result.error ?? null);
    showToast(result.error ?? "Account session is not ready. Please create an account or try again.");
    return false;
  }
  function promptGuestToSaveRewards() {
    if (authStatus === "guest") {
      setShowGuestRewardPrompt(true);
      showToast(t(locale, "daily.guestSaveToast"));
    }
  }

  async function ensureRewardAuth(captchaToken?: string): Promise<"ready" | "retry" | "failed"> {
    if (getAuthToken()) {
      return "ready";
    }

    setAuthStatus("checking");
    const result = await restartSupabaseGuest(applyAuthProfile, captchaToken);
    if (result.profile && getAuthToken()) {
      showToast(captchaToken ? t(locale, "daily.authReadyRetry") : t(locale, "daily.authReady"));
      return captchaToken ? "retry" : "ready";
    }

    setAuthStatus(result.error ? "error" : "offline");
    setAuthError(result.error ?? null);
    setShowGuestRewardPrompt(true);
    showToast(result.error ?? t(locale, "daily.authNeeded"));
    return "failed";
  }

  async function handleSendMagicLink(email: string, captchaToken: string): Promise<{ ok: boolean; error?: string }> {
    const redirectTo = typeof window === "undefined" ? undefined : authRedirectUrl(window.location);
    const result = await sendSupabaseMagicLink(email, redirectTo, captchaToken);
    if (result.ok) {
      showToast(t(locale, "settings.magicLinkSent"));
      return result;
    }
    showToast(result.error ?? t(locale, "settings.accountActionFailed"));
    return result;
  }

  async function handleSignOut(): Promise<{ ok: boolean; error?: string }> {
    const result = await signOutSupabaseSession();
    if (result.ok) {
      setAuthProfile(null);
      setAuthStatus("offline");
      setAuthError(null);
      setWallet(initialWallet);
      setShowGuestRewardPrompt(false);
      showToast(t(locale, "settings.signedOut"));
      return result;
    }
    showToast(result.error ?? t(locale, "settings.accountActionFailed"));
    return result;
  }

  async function handleNewGuest(): Promise<{ ok: boolean; error?: string }> {
    setAuthStatus("checking");
    const result = await restartSupabaseGuest(applyAuthProfile);
    if (result.profile) {
      applyAuthProfile(result.profile);
      setWallet(initialWallet);
      setShowGuestRewardPrompt(false);
      showToast(t(locale, "settings.guestStarted"));
      return { ok: true };
    }
    setAuthStatus(result.error ? "error" : "offline");
    setAuthError(result.error ?? null);
    showToast(result.error ?? t(locale, "settings.accountActionFailed"));
    return { ok: false, error: result.error };
  }

  function handleShareRoom() {
    const shareText = roomInviteUrl(room.roomCode);
    void navigator.clipboard?.writeText(shareText).catch(() => undefined);
    showToast(`Invite link copied for room ${room.roomCode}.`);
  }

  function handleCreateRoom(config: TableConfig, turnstileToken: string) {
    hostOnlineRoom(config, activeProfile.displayName, turnstileToken, "Room");
  }

  function handleJoinTable(config: TableConfig) {
    rememberLanSession(null);
    setLanEventLog(null);
    setLanAuditMessages(null);
    if (config.tableType === "coin") {
      showToast("Coin tables require an authoritative online room.");
      return;
    }

    const nextRoom = createRoom(config);
    setRoom(nextRoom);
    setTableConfig(config);
    setRoute("waiting");
    showToast(`Joined ${nextRoom.roomCode}.`);
  }

  function handleStartMatch() {
    if (lanSession) {
      startLanMatch(lanApiBase, lanSession)
        .then((snapshot) => {
          syncLanSnapshot(snapshot);
          setRoute("match");
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "LAN start failed."));
      return;
    }

    setIsPractice(false);
    setPracticeMode(null);
    setTutorialRuleset(null);
    clearPracticeState();
    clearMatchState();
    clearRiichiState();
    setTutorialOpen(false);
    setCurrentResult(result);
    if (room.config.mode === "riichi") {
      const nextMatch = riichi.createRiichiMatchState(`riichi-room-${room.roomCode}-${Date.now()}`);
      commitRiichiState(nextMatch, room.config);
    } else {
      const nextMatch = createMatchState(`room-${room.roomCode}-${Date.now()}`, { mode: room.config.mode });
      commitMatchState(nextMatch, room.config);
    }
    setRoute("match");
  }

  function handleRematch() {
    if (lanSession) {
      rematchLanRoom(lanApiBase, lanSession)
        .then((snapshot) => {
          syncLanSnapshot(snapshot);
          setRoute("match");
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "LAN rematch failed."));
      return;
    }

    handleStartMatch();
  }

  function handleLeaveRoom() {
    if (!lanSession) {
      setRoute("home");
      return;
    }

    const leavingSession = lanSession;
    leaveLanRoom(lanApiBase, lanSession)
      .then(() => {
        rememberLanSession(null);
        setLanEventLog(null);
        setLanAuditMessages(null);
        clearMatchState();
        clearRiichiState();
        clearPracticeState();
        setRoute("play");
        showToast(`Left room ${leavingSession.roomCode}.`);
      })
      .catch((error) => showToast(error instanceof Error ? error.message : "LAN leave failed."));
  }

  function handleStartPractice() {
    rememberLanSession(null);
    setLanEventLog(null);
    setLanAuditMessages(null);
    const practiceRoom = createPracticeRoom();
    const nextPractice = createPracticeMatch(`practice-${Date.now()}`);
    setRoom(practiceRoom);
    clearMatchState();
    clearRiichiState();
    commitPracticeState(nextPractice);
    setIsPractice(true);
    setPracticeMode("ai");
    setTutorialRuleset(null);
    setTutorialOpen(false);
    setRoute("match");
    showToast("AI practice table started.");
  }

  function handleStartTutorial() {
    rememberLanSession(null);
    setLanEventLog(null);
    setLanAuditMessages(null);
    const practiceRoom = createPracticeRoom();
    const nextPractice = createTutorialMatch();
    setRoom(practiceRoom);
    clearMatchState();
    clearRiichiState();
    commitPracticeState(nextPractice);
    setIsPractice(true);
    setPracticeMode("tutorial");
    setTutorialRuleset("hongkong");
    setTutorialOpen(true);
    setRoute("match");
    showToast("Old Hong Kong tutorial table started.");
  }

  function handleStartRiichiTutorial() {
    rememberLanSession(null);
    setLanEventLog(null);
    setLanAuditMessages(null);
    const practiceRoom = createPracticeRoom();
    const nextMatch = createRiichiTutorialState(`riichi-tutorial-${Date.now()}`);
    setRoom({ ...practiceRoom, config: { ...practiceRoom.config, mode: "riichi", tableType: "friendly" } });
    clearPracticeState();
    clearMatchState();
    commitRiichiState(nextMatch, { ...practiceRoom.config, mode: "riichi", tableType: "friendly" });
    setIsPractice(true);
    setPracticeMode("tutorial");
    setTutorialRuleset("riichi");
    setTutorialOpen(true);
    setRoute("match");
    showToast("Riichi tutorial table started.");
  }

  function handleMatchAction(intent: MatchIntent) {
    if (lanSession) {
      submitLanAction(lanApiBase, lanSession, intent)
        .then((snapshot) => {
          if (isMeldClaimIntent(intent)) {
            recordDailyMission({ type: "claim-melds" });
          }
          syncLanSnapshot(snapshot);
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "LAN action failed."));
      return;
    }

    const currentPractice = practiceStateRef.current;
    if (isPractice && currentPractice) {
      const nextPractice = resolvePracticeAction(currentPractice, intent);
      commitPracticeState(nextPractice);
      if (currentPractice.claimOffer && !nextPractice.claimOffer && isMeldClaimIntent(intent)) {
        recordDailyMission({ type: "claim-melds" });
      }
      if (nextPractice.phase === "complete") {
        const finishedResult = resultFromPractice(nextPractice);
        setCurrentResult(finishedResult);
        recordCompletedHandMissions(finishedResult);
        window.setTimeout(() => setRoute("result"), 500);
      }
      return;
    }

    const currentRiichiMatch = riichiEngineStateRef.current;
    if (currentRiichiMatch) {
      if (intent.type === "emote") {
        showToast("Emote sent.");
        return;
      }
      const riichiTile = intent.tile && riichi.isRiichiTile(intent.tile) ? intent.tile : undefined;
      const nextMatch = tutorialRuleset === "riichi"
        ? resolveRiichiTutorialAction(currentRiichiMatch, { ...intent, tile: riichiTile })
        : riichi.resolveRiichiAction(currentRiichiMatch, {
            seat: 0,
            type: intent.type,
            tile: riichiTile ?? (intent.type === "discard" ? currentRiichiMatch.players[0].hand[0] : undefined),
          });
      if (nextMatch.phase === "complete") {
        if (tutorialRuleset === "riichi") {
          const finishedResult = riichiStateToResult(nextMatch);
          commitRiichiState(nextMatch, tableConfig);
          setCurrentResult(finishedResult);
          recordCompletedHandMissions(finishedResult);
          showToast("Tsumo! Tutorial hand complete.");
          setRoute("result");
          return;
        }
        settleCompletedRiichiState(nextMatch);
        return;
      }
      commitRiichiState(nextMatch, tableConfig);
      return;
    }

    const currentMatch = matchEngineStateRef.current;
    if (currentMatch) {
      const nextMatch = resolveMatchAction(currentMatch, { seat: 0, type: intent.type, tile: intent.tile });
      commitMatchState(nextMatch, tableConfig);
      if (currentMatch.claimWindow && !nextMatch.claimWindow && isMeldClaimIntent(intent)) {
        recordDailyMission({ type: "claim-melds" });
      }
      if (nextMatch.phase === "complete") {
        const finishedResult = matchStateToResult(nextMatch, tableConfig.tableType);
        setCurrentResult(finishedResult);
        recordCompletedHandMissions(finishedResult);
        window.setTimeout(() => setRoute("result"), 500);
      }
      return;
    }
  }

  function syncLanSnapshot(snapshot: Awaited<ReturnType<typeof getLanRoom>>) {
    setRoom({
      roomCode: snapshot.roomCode,
      hostUserId: snapshot.hostUserId,
      config: snapshot.config,
      seats: snapshot.seats,
    });
    setTableConfig(snapshot.config);
    setLanEventLog(snapshot.eventLog);
    setLanAuditMessages(snapshot.auditLog.map((entry) => entry.message));
    setIsPractice(false);
    setPracticeMode(null);
    setTutorialRuleset(null);
    clearPracticeState();
    clearMatchState();

    if (snapshot.match) {
      setMatchView(snapshot.match);
      if (snapshot.phase === "playing") {
        setRoute((currentRoute) => (currentRoute === "waiting" ? "match" : currentRoute));
      }
      if (snapshot.phase === "complete" && snapshot.result) {
        setCurrentResult(snapshot.result);
        recordCompletedHandMissions(snapshot.result);
        setRoute("result");
      }
    }
  }

  function lanProfileFor(displayName: string) {
    const trimmedName = displayName.trim() || activeProfile.displayName;
    return {
      ...activeProfile,
      displayName: trimmedName,
      avatar: trimmedName.slice(0, 1).toUpperCase() || activeProfile.avatar,
    };
  }

  function hostOnlineRoom(config: TableConfig, displayName: string, turnstileToken: string, label: string) {
    rememberLanSession(null);
    setLanEventLog(null);
    setLanAuditMessages(null);
    clearPracticeState();
    clearMatchState();
    clearRiichiState();
    void ensureOnlineRoomAuth(turnstileToken).then((ready) => {
      if (!ready) return;
      createLanRoom(lanApiBase, config, lanProfileFor(displayName), turnstileToken)
        .then((response) => {
          rememberLanSession({ roomCode: response.room.roomCode, seat: response.seat, userId: response.userId });
          syncLanSnapshot(response.room);
          setRoute("waiting");
          showToast(`${label} ${response.room.roomCode} hosted.`);
        })
        .catch((error) => showToast(error instanceof Error ? error.message : `${label} host failed.`));
    });
  }

  function handleLanHost(displayName: string, turnstileToken: string, config: TableConfig) {
    hostOnlineRoom(config, displayName, turnstileToken, "Friend room");
  }
  function handleLanJoin(roomCode: string, displayName: string) {
    void ensureOnlineRoomAuth().then((ready) => {
      if (!ready) return;
      joinLanRoom(lanApiBase, roomCode, lanProfileFor(displayName))
        .then((response) => {
          rememberLanSession({ roomCode: response.room.roomCode, seat: response.seat, userId: response.userId });
          syncLanSnapshot(response.room);
          setRoute(response.room.phase === "playing" ? "match" : "waiting");
          showToast(`Joined friend room ${response.room.roomCode} as seat ${response.seat + 1}.`);
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "Friend room join failed."));
    });
  }
  function handleDiscordRoom(displayName: string, turnstileToken: string, config: TableConfig) {
    if ((discordActivity.status !== "ready" && discordActivity.status !== "authenticated") || !discordActivity.instanceId) {
      showToast("Discord Activity is not ready yet.");
      return;
    }

    const instanceId = discordActivity.instanceId;
    void ensureOnlineRoomAuth(turnstileToken).then((ready) => {
      if (!ready) return;
      joinDiscordActivityRoom(lanApiBase, {
        instanceId,
        config,
        profile: lanProfileFor(displayName),
      }, turnstileToken)
        .then((response) => {
          rememberLanSession({ roomCode: response.room.roomCode, seat: response.seat, userId: response.userId });
          syncLanSnapshot(response.room);
          setRoute(response.room.phase === "playing" ? "match" : "waiting");
          showToast(`Discord table ${response.room.roomCode} joined.`);
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "Discord table join failed."));
    });
  }
  function handleDiscordSignIn() {
    setDiscordActivity((state) => ({ ...state, status: "authenticating", error: null }));
    authenticateDiscordActivity(lanApiBase)
      .then((state) => {
        setDiscordActivity(state);
        if (state.status === "authenticated" && state.user) {
          showToast(`Signed in as ${state.user.displayName}.`);
        } else if (state.error) {
          showToast(state.error);
        }
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : "Discord sign-in failed.";
        setDiscordActivity((state) => ({ ...state, status: "error", error: message }));
        showToast(message);
      });
  }

  function roomInviteUrl(roomCode: string): string {
    const baseUrl = lanWebUrl ?? (typeof window === "undefined" ? "" : window.location.origin);
    const url = new URL(baseUrl || "http://127.0.0.1:5173");
    url.searchParams.set("room", roomCode);
    return url.toString();
  }


  function handleBuy(itemId: string) {
    const item = shopCatalog.find((entry) => entry.id === itemId);
    if (!item) {
      showToast("Catalog item unavailable.");
      return;
    }

    if (item.kind === "gem-pack") {
      if (!monetization.telegramStars) {
        showToast("Gem purchases are not enabled yet. Create an account so earned rewards are saved.");
        return;
      }
      createTelegramStarsInvoice(lanApiBase, activeProfile.userId, item.id)
        .then(async ({ invoiceLink }) => {
          const status = await openTelegramInvoice(invoiceLink);
          if (status === "paid") {
            showToast("Telegram payment confirmed. Updating wallet.");
            window.setTimeout(() => {
              getBackendWallet(lanApiBase, activeProfile.userId).then(setWallet).catch(() => undefined);
            }, 1200);
          } else if (status === "cancelled") {
            showToast("Telegram payment cancelled.");
          } else {
            showToast("Telegram invoice opened. Gems are granted after payment confirmation.");
          }
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "Telegram invoice failed."));
      return;
    }

    buyCatalogItemFromBackend(lanApiBase, activeProfile.userId, item.id)
      .then((response) => {
        setWallet(response.wallet);
        showToast(response.granted.kind === "coins" ? "Coin pack added from Gems." : "Cosmetic added to inventory.");
      })
      .catch((error) => showToast(error instanceof Error ? error.message : "Purchase failed."));
  }

  function handleClaimReward(rewardId: string, turnstileToken: string) {
    const reward = rewards.find((entry) => entry.id === rewardId);
    if (!reward) {
      showToast("Reward unavailable.");
      return;
    }

    void ensureRewardAuth(turnstileToken).then((authResult) => {
      if (authResult !== "ready") return;
      claimDailyRewardFromBackend(lanApiBase, activeProfile.userId, turnstileToken)
        .then((response) => {
          setWallet(response.wallet);
          setDailyClaimed(true);
          setRewards((items) => items.map((item) => (item.id === rewardId ? { ...response.reward, claimed: true } : item)));
          showToast(`Daily reward claimed. Streak ${response.streak}.`);
          promptGuestToSaveRewards();
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : "Daily reward failed.";
          if (message.includes("already claimed")) {
            setDailyClaimed(true);
          }
          showToast(message);
        });
    });
  }

  function handleClaimMission(missionId: string, turnstileToken: string) {
    void ensureRewardAuth(turnstileToken).then((authResult) => {
      if (authResult !== "ready") return;
      claimMissionFromBackend(lanApiBase, activeProfile.userId, missionId, turnstileToken)
        .then((response) => {
          setWallet(response.wallet);
          setMissions((items) => items.map((item) => (item.id === missionId ? response.mission : item)));
          showToast(`${response.mission.title} claimed.`);
          promptGuestToSaveRewards();
        })
        .catch((error) => showToast(error instanceof Error ? error.message : "Mission claim failed."));
    });
  }

  function recordDailyMission(event: { type: "play" } | { type: "win-with-pong" } | { type: "claim-melds"; count?: number }) {
    recordMissionProgressFromBackend(lanApiBase, activeProfile.userId, event)
      .then((response) => setMissions(response.missions))
      .catch(() => undefined);
  }

  function recordCompletedHandMissions(resultToRecord: MatchResult) {
    recordDailyMission({ type: "play" });
    if (resultToRecord.winnerSeat === 0 && resultToRecord.fanLines.some((line) => line.id.includes("pung") || line.id.includes("pong"))) {
      recordDailyMission({ type: "win-with-pong" });
    }
  }
  function handleSpinWheel(turnstileToken: string): Promise<void> {
    if (dailySpinUsed) {
      showToast("Lucky Draw already used today.");
      return Promise.resolve();
    }

    return ensureRewardAuth(turnstileToken).then((authResult) => {
      if (authResult !== "ready") return;
      return spinWheelFromBackend(lanApiBase, activeProfile.userId, turnstileToken)
        .then((response) => {
          setWallet(response.wallet);
          setDailySpinUsed(true);
          showToast(`Lucky Draw: ${rewardText(response.reward)}.`);
          promptGuestToSaveRewards();
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : "Lucky Draw failed.";
          if (message.includes("cap reached") || message.includes("already used")) {
            setDailySpinUsed(true);
          }
          showToast(message);
        });
    });
  }

  function handleRewardAd(turnstileToken: string): Promise<void> {
    return ensureRewardAuth(turnstileToken).then((authResult) => {
      if (authResult !== "ready" && authResult !== "retry") return;
      return rewardAdFromBackend(lanApiBase, activeProfile.userId)
        .then((response) => {
          setWallet(response.wallet);
          setDailyBonusClaims((count) => Math.min(3, count + 1));
          showToast(`Reward: ${rewardText(response.reward)}.`);
          promptGuestToSaveRewards();
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : "Reward failed.";
          if (message.includes("cap reached")) {
            setDailyBonusClaims(3);
          }
          showToast(message);
        });
    });
  }
  function isMeldClaimIntent(intent: MatchIntent) {
    return intent.type === "chi" || intent.type === "pong" || intent.type === "kong";
  }

  function rewardText(reward: { type: string; amount: number; itemId?: string }) {
    if (reward.itemId) {
      return reward.itemId;
    }
    return `${reward.amount.toLocaleString()} ${reward.type}`;
  }

  const screen = {
    home: (
      <>
        <HomeLobby
          locale={locale}
          profile={activeProfile}
          wallet={wallet}
          onNavigate={setRoute}
          onPractice={handleStartPractice}
          onHongKongTutorial={handleStartTutorial}
          onRiichiTutorial={handleStartRiichiTutorial}
        />
        <AuditReplayViewer
          events={mockAuditReplayEvents}
          playerNames={matchView.players.map((player) => player.name)}
        />
      </>
    ),
    play: (
      <PlayTablesHub
        discordActivity={discordActivity}
        lanWebUrl={lanWebUrl}
        locale={locale}
        profile={activeProfile}
        telegramMiniApp={telegramMiniApp}
        tables={publicTables}
        onlineAuthMessage={onlineRoomAuthMessage()}
        onCreate={() => setRoute("create")}
        onDiscordRoom={handleDiscordRoom}
        onDiscordSignIn={handleDiscordSignIn}
        onFriendHost={handleLanHost}
        onFriendJoin={handleLanJoin}
        onJoin={handleJoinTable}
      />
    ),
    create: (
      <CreateTable
        locale={locale}
        config={tableConfig}
        onBack={() => setRoute("play")}
        onChange={setTableConfig}
        onCreate={handleCreateRoom}
      />
    ),
    waiting: (
      <WaitingRoom
        locale={locale}
        activityLog={lanAuditMessages ?? undefined}
        room={room}
        onBack={() => (lanSession ? setRoute("play") : setRoute("create"))}
        onLeave={lanSession ? handleLeaveRoom : undefined}
        onCopy={handleShareRoom}
        onStart={handleStartMatch}
        canStart={!lanSession || lanSession.userId === room.hostUserId}
        shareHint={lanSession ? `Invite link: ${roomInviteUrl(room.roomCode)} | Code: ${room.roomCode}` : null}
        statusText={
          lanSession
            ? lanSession.seat === 0
              ? "You are hosting this friend room."
              : "Waiting for the host to start the hand."
            : undefined
        }
      />
    ),
    match: (
      <InMatch
        isPractice={isPractice}
        eventLog={lanEventLog ?? practiceState?.eventLog ?? matchEngineState?.eventLog}
        hideTimer={practiceMode === "tutorial"}
        locale={locale}
        tutorialOpen={tutorialOpen}
        view={matchView}
        onAction={handleMatchAction}
        onExit={lanSession ? handleLeaveRoom : () => setRoute("home")}
        onRestartTutorial={() => setTutorialOpen(true)}
        onTutorialClose={() => setTutorialOpen(false)}
      />
    ),
    result: (
      <Result
        result={currentResult}
        locale={locale}
        onHome={() => setRoute("home")}
        onRematch={practiceMode === "tutorial" ? (tutorialRuleset === "riichi" ? handleStartRiichiTutorial : handleStartTutorial) : isPractice ? handleStartPractice : handleRematch}
      />
    ),
    shop: <Shop locale={locale} catalog={shopCatalog} purchasesEnabled={monetization.enabledGemProviders.length > 0} wallet={wallet} onBuy={handleBuy} />,
    daily: (
      <DailyRewards
        bonusClaims={dailyBonusClaims}
        dailyClaimed={dailyClaimed}
        locale={locale}
        missions={missions}
        rewards={rewards}
        spinUsed={dailySpinUsed}
        streakDays={dailyStreakDays}
        onClaim={handleClaimReward}
        onMissionClaim={handleClaimMission}
        onSpin={handleSpinWheel}
        onRewardAd={handleRewardAd}
        onSaveGuestRewards={() => setRoute("settings")}
        onDismissGuestSavePrompt={() => setShowGuestRewardPrompt(false)}
        showGuestSavePrompt={showGuestRewardPrompt}
        authPending={authStatus === "checking"}
        authWarning={authStatus === "error" || authStatus === "offline" ? authError ?? t(locale, "daily.authNeeded") : null}
      />
    ),
    settings: (
      <Settings
        account={{ status: authStatus, profile: authProfile, userId: playerId, error: authError }}
        locale={locale}
        onLocaleChange={setLocale}
        onNewGuest={handleNewGuest}
        onSendMagicLink={handleSendMagicLink}
        onSignOut={handleSignOut}
      />
    ),
  }[route];

  return (
    <div className={`app-shell ${route === "match" ? "app-shell-match" : ""}`.trim()}>
      <header className="top-bar">
        <button className="brand-button" type="button" onClick={() => setRoute("home")}>
          <span className="brand-mark">M</span>
          <span>Mahjong Party</span>
        </button>
        <div className="top-currencies">
          <CurrencyPill kind="coins" label={t(locale, "currency.coins")} value={wallet.coins} />
          <CurrencyPill kind="gems" label={t(locale, "currency.gems")} value={wallet.gems} />
        </div>
      </header>

      <main className="app-main">
        <Suspense fallback={<div className="screen route-loading" aria-live="polite">Loading...</div>}>{screen}</Suspense>
      </main>

      <nav className="bottom-nav" aria-label="Primary">
        {navItems.map((item) => (
          <Button
            key={item.route}
            tone={route === item.route ? "primary" : "ghost"}
            onClick={() => setRoute(item.route)}
          >
            {t(locale, item.labelKey)}
          </Button>
        ))}
      </nav>
      <Toast message={toast} />
    </div>
  );
}
















