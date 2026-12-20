/**
 * Minimal useTheme dark-token shim for Shade-DS Core/Button and SuccessLayer.
 * Mirrors darkThemeColors and rawTheme token shape/values from Shade-DS Theme.tsx (MIT, Shifat Masud),
 * backed by existing shadeTokens and getBorder1px from src/theme.ts.
 */
import { getBorder1px, shadeTokens } from '../../../theme';

const px = (value: number) => `${value}px`;

const darkTheme = {
  Color: {
    Base: {
      Surface: {
        '1': shadeTokens.Base.Surface[1], // #121212
        '2': shadeTokens.Base.Surface[2], // #1E1E1E
        '3': shadeTokens.Base.Surface[3], // #333333
      },
      Content: {
        '1': shadeTokens.Base.Content[1], // #E0E0E0
        '2': shadeTokens.Base.Content[2], // #AAAAAA
        '3': shadeTokens.Base.Content[3], // #777777
      },
    },
    Accent: {
      Surface: { '1': shadeTokens.Accent.Surface[1] }, // #f0f0f0
      Content: { '1': shadeTokens.Accent.Content[1] }, // #0f0f0f
    },
    Success: {
      Surface: { '1': shadeTokens.Success.Surface[1] }, // #032a1d
      Content: { '1': shadeTokens.Success.Content[1] }, // #6DD78C
    },
    Error: {
      Surface: { '1': shadeTokens.Error.Surface[1] }, // #281718
      Content: { '1': shadeTokens.Error.Content[1] }, // #FF453A
    },
  },
  effects: {
    'Effect.Shadow.Drop.1': shadeTokens.Drop[1], // 0 2px 4px rgba(0, 0, 0, 0.1)
    'Effect.Shadow.Drop.2': '0 4px 8px rgba(0,0,0,0.12)',
    'Effect.Shadow.Drop.3': '0 8px 16px rgba(0,0,0,0.15)',
    'Effect.Shadow.Inset.1': 'inset 0 1px 2px rgba(0,0,0,0.1)',
  },
  border: {
    getBorder1px: (color: string) => ({
      border: 'none' as const,
      boxShadow: getBorder1px(color),
    }),
    getOutline2px: (color: string) => ({
      border: 'none' as const,
      outline: `2px solid ${color}`,
      outlineOffset: '-2px',
    }),
  },
  height: {
    'Height.XS': px(shadeTokens.Height.XS), // 32px
    'Height.S': px(40),
    'Height.M': px(shadeTokens.Height.M), // 44px
    'Height.L': px(shadeTokens.Height.L), // 56px
    'Height.XL': px(64),
  },
  space: {
    'Space.2XS': px(2),
    'Space.XS': px(shadeTokens.Space.XS), // 4px
    'Space.S': px(shadeTokens.Space.S), // 8px
    'Space.M': px(shadeTokens.Space.M), // 12px
    'Space.L': px(shadeTokens.Space.L), // 16px
    'Space.XL': px(shadeTokens.Space.XL), // 24px
  },
  radius: {
    'Radius.S': px(4),
    'Radius.M': px(8),
    'Radius.L': px(12),
    'Radius.XL': px(16),
    'Radius.Full': px(shadeTokens.Radius.Full), // 9999px
  },
  opacity: {
    'Opacity.Subtle': 0.1,
    'Opacity.Light': 0.2,
    'Opacity.Medium': 0.5,
    'Opacity.High': 0.8,
    'Opacity.Disabled': 0.4,
    'Opacity.Hover': 0.08,
    'Opacity.Pressed': 0.12,
  },
  Type: {
    Readable: {
      Label: {
        L: {
          fontSize: px(shadeTokens.Label.L.fontSize),
          lineHeight: shadeTokens.Label.L.lineHeight,
          fontWeight: shadeTokens.Label.L.fontWeight,
          letterSpacing: shadeTokens.Label.L.letterSpacing,
          fontFamily: "'Inter', sans-serif",
        },
        M: {
          fontSize: px(shadeTokens.Label.M.fontSize),
          lineHeight: shadeTokens.Label.M.lineHeight,
          fontWeight: shadeTokens.Label.M.fontWeight,
          letterSpacing: shadeTokens.Label.M.letterSpacing,
          fontFamily: "'Inter', sans-serif",
        },
        S: {
          fontSize: px(shadeTokens.Label.S.fontSize),
          lineHeight: shadeTokens.Label.S.lineHeight,
          fontWeight: shadeTokens.Label.S.fontWeight,
          letterSpacing: shadeTokens.Label.S.letterSpacing,
          fontFamily: "'Inter', sans-serif",
        },
      },
    },
  },
};

export const useTheme = () => ({ theme: darkTheme });
