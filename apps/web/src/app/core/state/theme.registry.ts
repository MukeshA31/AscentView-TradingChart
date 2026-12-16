import { ChartThemeConfig } from '../../features/chart/models/chart-models';

export type ThemeId = 'light' | 'pure-white' | 'dark' | 'black' | 'champagne-slate';

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  isDark: boolean;
  swatches: [string, string, string];
  chart: ChartThemeConfig;
}

function buildChartTheme(
  isDark: boolean,
  background: string,
  gridColor: string,
  textColor: string,
  wickColor: string,
  lineColor: string
): ChartThemeConfig {
  const bullColor = isDark ? '#1FD198' : '#00A878';
  const bearColor = isDark ? '#FF5364' : '#E5303F';
  const candleUpBorder = isDark ? '#0FA374' : '#007A57';
  const candleDownBorder = isDark ? '#C93242' : '#B01E2B';
  return {
    background,
    gridColor,
    crosshairColor: isDark ? 'rgba(209, 164, 80, 0.58)' : 'rgba(43, 23, 3, 0.52)',
    textColor,
    bullColor,
    bearColor,
    candleUpBorder,
    candleDownBorder,
    wickUp: isDark ? bullColor : candleUpBorder,
    wickDown: isDark ? bearColor : candleDownBorder,
    wickColor,
    volumeBullColor: isDark ? 'rgba(31, 209, 152, 0.38)' : 'rgba(0, 168, 120, 0.44)',
    volumeBearColor: isDark ? 'rgba(255, 83, 100, 0.38)' : 'rgba(229, 48, 63, 0.44)',
    lineColor,
    areaTopColor: isDark ? 'rgba(255, 209, 102, 0.38)' : 'rgba(196, 122, 18, 0.28)',
    areaBottomColor: isDark ? 'rgba(255, 209, 102, 0.03)' : 'rgba(196, 122, 18, 0.03)',
    isDark,
  };
}

export const THEME_LIST: readonly ThemeDefinition[] = [
  {
    id: 'light',
    label: 'Warm Ivory',
    isDark: false,
    swatches: ['#F7F3EC', '#FFFFFF', '#885216'],
    chart: buildChartTheme(false, '#FFFFFF', 'rgba(42, 46, 57, 0.14)', '#131722', '#2A2E39', '#885216'),
  },
  {
    id: 'pure-white',
    label: 'Pure White',
    isDark: false,
    swatches: ['#F5F6F8', '#FFFFFF', '#8E5B1E'],
    chart: buildChartTheme(false, '#FFFFFF', 'rgba(30, 34, 45, 0.14)', '#1E222D', '#434651', '#8E5B1E'),
  },
  {
    id: 'dark',
    label: 'Obsidian Gold',
    isDark: true,
    swatches: ['#0C0A08', '#120E0A', '#D1A450'],
    chart: buildChartTheme(true, '#120E0A', 'rgba(182, 169, 152, 0.14)', '#C9BDAE', '#807666', '#D1A450'),
  },
  {
    id: 'black',
    label: 'Pure Black',
    isDark: true,
    swatches: ['#040404', '#070707', '#D1A450'],
    chart: buildChartTheme(true, '#070707', 'rgba(184, 178, 168, 0.14)', '#C9C3B8', '#787268', '#D1A450'),
  },
  {
    id: 'champagne-slate',
    label: 'Champagne Slate',
    isDark: true,
    swatches: ['#0D1015', '#13171E', '#D1A450'],
    chart: buildChartTheme(true, '#13171E', 'rgba(169, 178, 193, 0.14)', '#C2CBD9', '#6F7A8A', '#D1A450'),
  },
];

export const THEME_MAP: Record<ThemeId, ThemeDefinition> = THEME_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ThemeId, ThemeDefinition>
);

export function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return Boolean(value && value in THEME_MAP);
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEME_MAP[id] ?? THEME_MAP.light;
}
