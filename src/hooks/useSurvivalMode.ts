import { useEffect, useState } from 'react';

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: 'change', listener: () => void) => void;
  removeEventListener?: (type: 'change', listener: () => void) => void;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener?: (type: 'levelchange' | 'chargingchange', listener: () => void) => void;
  removeEventListener?: (type: 'levelchange' | 'chargingchange', listener: () => void) => void;
}

export interface SurvivalStatus {
  recommended: boolean;
  reason: string | null;
  batteryPct: number | null;
  charging: boolean | null;
  networkType: string | null;
  saveData: boolean;
}

export function useSurvivalMode(): SurvivalStatus {
  const [status, setStatus] = useState<SurvivalStatus>({
    recommended: false,
    reason: null,
    batteryPct: null,
    charging: null,
    networkType: null,
    saveData: false,
  });

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    let disposed = false;
    let batteryRef: BatteryManagerLike | null = null;

    const nav = navigator as Navigator & {
      connection?: NetworkInformationLike;
      mozConnection?: NetworkInformationLike;
      webkitConnection?: NetworkInformationLike;
      getBattery?: () => Promise<BatteryManagerLike>;
    };

    const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;

    const evaluate = () => {
      if (disposed) return;
      const saveData = Boolean(conn?.saveData);
      const effectiveType = conn?.effectiveType || null;
      const isSlowNet = effectiveType === 'slow-2g' || effectiveType === '2g';
      const batteryPct = batteryRef ? Math.round(batteryRef.level * 100) : null;
      const charging = batteryRef ? batteryRef.charging : null;
      const isLowBattery = batteryPct !== null && batteryPct < 20 && charging === false;

      let reason: string | null = null;
      if (isLowBattery) {
        reason = `Battery at ${batteryPct}% (not charging) — switch to OLED Survival Mode to save power.`;
      } else if (saveData) {
        reason = 'Data Saver is active — switch to 2D Survival Mode for faster emergency loading.';
      } else if (isSlowNet) {
        reason = `Slow ${effectiveType?.toUpperCase()} connection detected — 2D Survival Mode recommended.`;
      }

      setStatus({
        recommended: Boolean(reason),
        reason,
        batteryPct,
        charging,
        networkType: effectiveType,
        saveData,
      });
    };

    evaluate();
    conn?.addEventListener?.('change', evaluate);

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          if (disposed) return;
          batteryRef = bat;
          evaluate();
          bat.addEventListener?.('levelchange', evaluate);
          bat.addEventListener?.('chargingchange', evaluate);
        })
        .catch(() => {
          // Battery API unavailable or restricted
        });
    }

    return () => {
      disposed = true;
      conn?.removeEventListener?.('change', evaluate);
      batteryRef?.removeEventListener?.('levelchange', evaluate);
      batteryRef?.removeEventListener?.('chargingchange', evaluate);
    };
  }, []);

  return status;
}
