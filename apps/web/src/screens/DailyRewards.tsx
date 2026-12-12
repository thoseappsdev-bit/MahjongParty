import { Button, Panel } from "@mahjong/ui";
import { formatT, t } from "@mahjong/i18n";
import type { DailyMission, DailyReward, DailyStreakDay, LocaleCode } from "@mahjong/shared-types";
import { Coins, Gift, Sparkles, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { TurnstileWidget } from "../turnstile/TurnstileWidget";

const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";

function DailyCardHeader({ icon: Icon, title, detail }: { icon: LucideIcon; title: string; detail: string }) {
  return (
    <div className="daily-card-header">
      <Icon aria-hidden="true" size={18} />
      <div>
        <strong>{title}</strong>
        <small>{detail}</small>
      </div>
    </div>
  );
}

function SpinWheelPreview({ spinning }: { spinning: boolean }) {
  const wedges = ["Coins", "Gems", "Coins", "Fragment", "Coins", "Gems"];
  return (
    <div className={`spin-wheel ${spinning ? "is-spinning" : ""}`} aria-hidden="true">
      <div className="spin-wheel-pointer" />
      <div className="spin-wheel-face">
        {wedges.map((label, index) => (
          <span key={`${label}-${index}`} style={{ transform: `rotate(${index * 60}deg)` }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function DailyRewards({
  bonusClaims,
  dailyClaimed,
  locale,
  missions,
  rewards,
  spinUsed,
  streakDays,
  onClaim,
  onMissionClaim,
  onSpin,
  onRewardAd,
  onSaveGuestRewards,
  onDismissGuestSavePrompt,
  showGuestSavePrompt,
  authPending,
  authWarning,
}: {
  bonusClaims: number;
  dailyClaimed: boolean;
  locale: LocaleCode;
  missions: DailyMission[];
  rewards: DailyReward[];
  spinUsed: boolean;
  streakDays: DailyStreakDay[];
  onClaim: (rewardId: string, turnstileToken: string) => void;
  onMissionClaim: (missionId: string, turnstileToken: string) => void;
  onSpin: (turnstileToken: string) => Promise<void>;
  onRewardAd: (turnstileToken: string) => Promise<void>;
  onSaveGuestRewards: () => void;
  onDismissGuestSavePrompt: () => void;
  showGuestSavePrompt: boolean;
  authPending: boolean;
  authWarning: string | null;
}) {
  const dailyReward = rewards.find((reward) => reward.id === "daily-login") ?? rewards[0];
  const bonusCap = 3;
  const bonusUsed = bonusClaims >= bonusCap;
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [spinState, setSpinState] = useState<"idle" | "spinning">("idle");
  const [bonusState, setBonusState] = useState<"idle" | "claiming">("idle");
  const economyMutationBlocked = Boolean(authPending || (turnstileSiteKey && !turnstileToken));

  function consumeTurnstileToken(): string | null {
    if (economyMutationBlocked) return null;
    const token = turnstileToken ?? "";
    setTurnstileToken(null);
    setTurnstileResetKey((key) => key + 1);
    return token;
  }

  function claimReward(rewardId: string) {
    const token = consumeTurnstileToken();
    if (token !== null) onClaim(rewardId, token);
  }

  function claimMission(missionId: string) {
    const token = consumeTurnstileToken();
    if (token !== null) onMissionClaim(missionId, token);
  }

  async function spin() {
    const token = consumeTurnstileToken();
    if (token === null) return;
    setSpinState("spinning");
    try {
      await wait(900);
      await onSpin(token);
    } finally {
      setSpinState("idle");
    }
  }

  async function claimBonus() {
    const token = consumeTurnstileToken();
    if (token === null) return;
    setBonusState("claiming");
    try {
      await wait(650);
      await onRewardAd(token);
    } finally {
      setBonusState("idle");
    }
  }

  return (
    <div className="screen">
      <div className="screen-heading">
        <div>
          <h1>{t(locale, "daily.title")}</h1>
          <p>{t(locale, "daily.subtitle")}</p>
        </div>
      </div>

      {turnstileSiteKey ? (
        <div className="turnstile-gate turnstile-gate-economy">
          <TurnstileWidget
            action="economy_claim"
            ariaLabel="Verify reward claim"
            onToken={setTurnstileToken}
            resetKey={turnstileResetKey}
            siteKey={turnstileSiteKey}
          />
        </div>
      ) : null}

      {authWarning ? (
        <Panel className="guest-save-panel auth-warning-panel">
          <div>
            <strong>{t(locale, "daily.authWarningTitle")}</strong>
            <p>{authWarning}</p>
          </div>
          <div className="guest-save-actions">
            <Button tone="primary" onClick={onSaveGuestRewards}>{t(locale, "daily.guestSaveAction")}</Button>
          </div>
        </Panel>
      ) : null}

      {showGuestSavePrompt ? (
        <Panel className="guest-save-panel">
          <div>
            <strong>{t(locale, "daily.guestSaveTitle")}</strong>
            <p>{t(locale, "daily.guestSaveBody")}</p>
          </div>
          <div className="guest-save-actions">
            <Button tone="primary" onClick={onSaveGuestRewards}>{t(locale, "daily.guestSaveAction")}</Button>
            <Button tone="ghost" onClick={onDismissGuestSavePrompt}>{t(locale, "common.dismiss")}</Button>
          </div>
        </Panel>
      ) : null}

      <div className="daily-actions">
        <Panel className="daily-card">
          <DailyCardHeader icon={Gift} title={dailyReward.title} detail={dailyReward.detail} />
          <p>
            {dailyReward.rewardCoins.toLocaleString()} Coins
            {dailyReward.rewardGems > 0 ? ` + ${dailyReward.rewardGems} Gems` : ""}
          </p>
          <Button disabled={dailyClaimed || economyMutationBlocked} onClick={() => claimReward(dailyReward.id)}>
            {dailyClaimed ? t(locale, "common.claimed") : t(locale, "common.claim")}
          </Button>
        </Panel>
        <Panel className="daily-card">
          <DailyCardHeader icon={Sparkles} title="Lucky Draw" detail={t(locale, "daily.odds")} />
          <SpinWheelPreview spinning={spinState === "spinning"} />
          <p>{t(locale, "daily.spinDetail")}</p>
          <div className="odds-list" aria-label={t(locale, "daily.odds")}>
            <span>Coins 80%</span>
            <span>Gems 20%</span>
          </div>
          <Button disabled={spinUsed || economyMutationBlocked || spinState === "spinning"} tone="secondary" onClick={spin}>
            {spinUsed ? t(locale, "common.claimed") : t(locale, "daily.spin")}
          </Button>
        </Panel>
        <Panel className="daily-card">
          <DailyCardHeader
            icon={Coins}
            title={t(locale, "daily.bonusTitle")}
            detail={formatT(locale, "daily.bonusUsed", { used: bonusClaims, cap: bonusCap })}
          />
          <p>{t(locale, "daily.adDetail")}</p>
          {bonusState === "claiming" ? <div className="bonus-progress" aria-live="polite">{t(locale, "daily.bonusProgress")}</div> : null}
          <Button disabled={bonusUsed || economyMutationBlocked || bonusState === "claiming"} tone="ghost" onClick={claimBonus}>
            {bonusState === "claiming" ? t(locale, "daily.bonusProgress") : t(locale, "daily.watchAd")}
          </Button>
        </Panel>
      </div>

      <Panel className="daily-card daily-streak-panel">
        <div>
          <h2>{t(locale, "daily.streakTitle")}</h2>
          <p>{t(locale, "daily.streakDetail")}</p>
        </div>
        <div className="streak-calendar" aria-label={t(locale, "daily.streakTitle")}>
          {streakDays.map((day) => (
            <div className={`streak-day ${day.status}`} key={day.day}>
              <strong>{formatT(locale, "daily.day", { day: day.day })}</strong>
              <span>
                {day.rewardCoins.toLocaleString()} Coins
                {day.rewardGems > 0 ? ` + ${day.rewardGems} Gems` : ""}
              </span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel className="daily-card daily-missions-panel">
        <div>
          <h2>{t(locale, "daily.missionsTitle")}</h2>
          <p>{t(locale, "daily.missionsDetail")}</p>
        </div>
        <div className="mission-list">
          {missions.map((mission) => {
            const complete = mission.progress >= mission.target;
            const progressPercent = Math.min(100, Math.round((mission.progress / mission.target) * 100));
            return (
              <div className="mission-row" key={mission.id}>
                <div>
                  <strong>{mission.title}</strong>
                  <span>{mission.detail}</span>
                </div>
                <div className="mission-progress">
                  <span>
                    {mission.progress}/{mission.target}
                  </span>
                  <progress value={mission.progress} max={mission.target} />
                  <small>{mission.rewardCoins.toLocaleString()} Coins</small>
                </div>
                <Button disabled={!complete || mission.claimed || economyMutationBlocked} tone={complete ? "secondary" : "ghost"} onClick={() => claimMission(mission.id)}>
                  {mission.claimed ? t(locale, "common.claimed") : complete ? t(locale, "common.claim") : `${progressPercent}%`}
                </Button>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
