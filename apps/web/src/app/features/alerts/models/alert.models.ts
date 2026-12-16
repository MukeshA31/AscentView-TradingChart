export type AlertConditionType =
  | 'price_above'          // Price > threshold
  | 'price_below'          // Price < threshold
  | 'price_crossing'       // Price crosses threshold (up or down)
  | 'price_crossing_up'    // Price crosses from below to above
  | 'price_crossing_down'  // Price crosses from above to below
  | 'percent_change_up'    // 24h/session % change >= X
  | 'percent_change_down'  // 24h/session % change <= -X
  | 'volume_spike'         // Current Volume >= X * AvgVolume
  | 'rsi_above'            // RSI > threshold (e.g. 70)
  | 'rsi_below'            // RSI < threshold (e.g. 30)
  | 'ma_cross_above'       // Price or Fast MA crosses above Slow MA
  | 'ma_cross_below';      // Price or Fast MA crosses below Slow MA

export type AlertFrequency = 'once' | 'every_time';
export type AlertStatus = 'active' | 'paused' | 'triggered' | 'expired';

export interface IAlertCondition {
  type: AlertConditionType;
  threshold: number;
  secondaryThreshold?: number; // e.g. for channels or secondary MA
  period?: number;             // e.g. 14 for RSI, 20 for MA
}

export interface IAlertNotificationOptions {
  inAppPopup: boolean;
  soundAlert: boolean;
  browserNotification: boolean;
  emailNotification: boolean;
}

export interface IAlertLog {
  id: string;
  alertId: string;
  symbol: string;
  triggeredPrice: number;
  triggeredValue: number;
  message: string;
  triggeredAt: number;
}

export interface IAlertConfig {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
  condition: IAlertCondition;
  frequency: AlertFrequency;
  notification: IAlertNotificationOptions;
  message?: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null; // epoch ms or null if never
  status: AlertStatus;
  lastTriggeredAt: number | null;
  triggerCount: number;
}
