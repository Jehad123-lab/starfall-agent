/**
 * useTheme dark-token shim for Shade-DS Core/Button and SuccessLayer.
 * Mirrors darkThemeColors and rawTheme token shape/values from Shade-DS Theme.tsx (MIT, Shifat Masud),
 * backed strictly by shadeTokens, getBorder1px, and getOutline1px from src/theme.ts.
 */
import { getBorder1px, getOutline1px, shadeTokens } from '../../../theme';

const px = (value: number) => `${value}px`;
const ms = (value: number) => `${value}ms`;

const darkTheme = {
  Color: {
    Base: {
      Surface: {
        '1': shadeTokens.Base.Surface[1],
        '2': shadeTokens.Base.Surface[2],
        '3': shadeTokens.Base.Surface[3],
      },
      Content: {
        '1': shadeTokens.Base.Content[1],
        '2': shadeTokens.Base.Content[2],
        '3': shadeTokens.Base.Content[3],
      },
    },
    Accent: {
      Surface: { '1': shadeTokens.Accent.Surface[1] },
      Content: { '1': shadeTokens.Accent.Content[1] },
    },
    Success: {
      Surface: { '1': shadeTokens.Success.Surface[1] },
      Content: { '1': shadeTokens.Success.Content[1] },
    },
    Warning: {
      Surface: { '1': shadeTokens.Warning.Surface[1] },
      Content: { '1': shadeTokens.Warning.Content[1] },
    },
    Error: {
      Surface: { '1': shadeTokens.Error.Surface[1] },
      Content: { '1': shadeTokens.Error.Content[1] },
    },
    Focus: {
      Surface: { '1': shadeTokens.Focus.Surface[1] },
      Content: { '1': shadeTokens.Focus.Content[1] },
    },
    Active: {
      Surface: { '1': shadeTokens.Active.Surface[1] },
      Content: { '1': shadeTokens.Active.Content[1] },
    },
  },
  effects: {
    'Effect.Shadow.Drop.1': shadeTokens.Drop[1],
    'Effect.Shadow.Drop.2': shadeTokens.Drop[2],
    'Effect.Shadow.Drop.3': shadeTokens.Drop[3],
    'Effect.Shadow.Inset.1': shadeTokens.Inset[1],
  },
  border: {
    getBorder1px,
    getOutline1px,
  },
  height: {
    'Height.XS': px(shadeTokens.Height.XS),
    'Height.S': px(shadeTokens.Height.S),
    'Height.M': px(shadeTokens.Height.M),
    'Height.L': px(shadeTokens.Height.L),
    'Height.XL': px(shadeTokens.Height.XL),
    'Height.Half': px(shadeTokens.Height.Half),
  },
  space: {
    'Space.2XS': px(shadeTokens.Space['2XS']),
    'Space.XS': px(shadeTokens.Space.XS),
    'Space.S': px(shadeTokens.Space.S),
    'Space.M': px(shadeTokens.Space.M),
    'Space.L': px(shadeTokens.Space.L),
    'Space.XL': px(shadeTokens.Space.XL),
    'Space.2XL': px(shadeTokens.Space['2XL']),
    'Space.3XL': px(shadeTokens.Space['3XL']),
    'Space.4XL': px(shadeTokens.Space['4XL']),
    'Space.5XL': px(shadeTokens.Space['5XL']),
    'Space.6XL': px(shadeTokens.Space['6XL']),
    'Space.7XL': px(shadeTokens.Space['7XL']),
    'Space.8XL': px(shadeTokens.Space['8XL']),
    'Space.9XL': px(shadeTokens.Space['9XL']),
    'Space.10XL': px(shadeTokens.Space['10XL']),
    'Space.11XL': px(shadeTokens.Space['11XL']),
    'Space.12XL': px(shadeTokens.Space['12XL']),
    'Space.13XL': px(shadeTokens.Space['13XL']),
    'Space.14XL': px(shadeTokens.Space['14XL']),
  },
  radius: {
    'Radius.S': px(shadeTokens.Radius.S),
    'Radius.M': px(shadeTokens.Radius.M),
    'Radius.L': px(shadeTokens.Radius.L),
    'Radius.XL': px(shadeTokens.Radius.XL),
    'Radius.Full': px(shadeTokens.Radius.Full),
  },
  time: {
    'Time.1x': ms(shadeTokens.Time['1x']),
    'Time.2x': ms(shadeTokens.Time['2x']),
    'Time.3x': ms(shadeTokens.Time['3x']),
    'Time.4x': ms(shadeTokens.Time['4x']),
    'Time.Subtle.1': ms(shadeTokens.Time.Subtle[1]),
    'Time.Subtle.2': ms(shadeTokens.Time.Subtle[2]),
  },
  opacity: {
    'Opacity.Subtle': shadeTokens.Opacity.Subtle,
    'Opacity.Light': shadeTokens.Opacity.Light,
    'Opacity.Medium': shadeTokens.Opacity.Medium,
    'Opacity.High': shadeTokens.Opacity.High,
    'Opacity.Disabled': shadeTokens.Opacity.Disabled,
    'Opacity.Hover': shadeTokens.Opacity.Hover,
    'Opacity.Pressed': shadeTokens.Opacity.Pressed,
  },
  Type: {
    Readable: {
      Title: {
        L: { ...shadeTokens.Type.Readable.Title.L, fontSize: px(shadeTokens.Type.Readable.Title.L.fontSize) },
        M: { ...shadeTokens.Type.Readable.Title.M, fontSize: px(shadeTokens.Type.Readable.Title.M.fontSize) },
        S: { ...shadeTokens.Type.Readable.Title.S, fontSize: px(shadeTokens.Type.Readable.Title.S.fontSize) },
      },
      Body: {
        L: { ...shadeTokens.Type.Readable.Body.L, fontSize: px(shadeTokens.Type.Readable.Body.L.fontSize) },
        M: { ...shadeTokens.Type.Readable.Body.M, fontSize: px(shadeTokens.Type.Readable.Body.M.fontSize) },
        S: { ...shadeTokens.Type.Readable.Body.S, fontSize: px(shadeTokens.Type.Readable.Body.S.fontSize) },
      },
      Label: {
        L: { ...shadeTokens.Type.Readable.Label.L, fontSize: px(shadeTokens.Type.Readable.Label.L.fontSize) },
        M: { ...shadeTokens.Type.Readable.Label.M, fontSize: px(shadeTokens.Type.Readable.Label.M.fontSize) },
        S: { ...shadeTokens.Type.Readable.Label.S, fontSize: px(shadeTokens.Type.Readable.Label.S.fontSize) },
      },
    },
  },
};

export const useTheme = () => ({ theme: darkTheme });
