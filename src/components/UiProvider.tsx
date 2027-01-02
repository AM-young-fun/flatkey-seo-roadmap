"use client";

import { ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { ThemeConfig } from "antd";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { InteractionFeedback } from "./InteractionFeedback";

export const uiTheme: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorBgBase: "#ffffff",
    colorBgLayout: "#ffffff",
    colorTextBase: "#182239",
    colorTextLightSolid: "#ffffff",
    colorPrimary: "#5142c7",
    colorInfo: "#5142c7",
    colorPrimaryHover: "#4534ab",
    colorPrimaryActive: "#372997",
    colorText: "#243450",
    colorTextSecondary: "#5b6982",
    colorTextPlaceholder: "#6b7890",
    colorTextDisabled: "#758197",
    colorBorder: "#cfd7e6",
    colorBorderSecondary: "#e1e6f0",
    colorBgContainer: "#ffffff",
    colorBgElevated: "#ffffff",
    colorBgContainerDisabled: "#f0f3f8",
    controlHeight: 40,
    borderRadius: 9,
    fontSize: 14,
    fontFamily: "'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', 'Yu Gothic', Meiryo, sans-serif",
    controlOutline: "rgba(81, 66, 199, 0.14)",
    controlOutlineWidth: 3,
    controlItemBgHover: "#f3f5fb",
    controlItemBgActive: "#eef0ff",
    controlItemBgActiveHover: "#e8eafb",
    boxShadowSecondary: "0 8px 24px rgba(32, 44, 82, 0.12)",
  },
  components: {
    Select: {
      selectorBg: "#ffffff",
      hoverBorderColor: "#877ade",
      activeBorderColor: "#5142c7",
      activeOutlineColor: "rgba(81, 66, 199, 0.14)",
      optionSelectedBg: "#eef0ff",
      optionSelectedColor: "#5142c7",
      optionSelectedFontWeight: 600,
      optionActiveBg: "#f4f5fd",
      optionPadding: "10px 12px",
      optionHeight: 40,
      optionFontSize: 14,
      optionLineHeight: "20px",
      zIndexPopup: 1200,
      borderRadiusLG: 12,
    },
    Input: {
      paddingInline: 12,
      inputFontSize: 13,
      hoverBorderColor: "#877ade",
      activeBorderColor: "#5142c7",
      activeShadow: "0 0 0 3px rgba(81, 66, 199, 0.14)",
      hoverBg: "#ffffff",
      activeBg: "#ffffff",
    },
    InputNumber: {
      paddingInline: 12,
      hoverBorderColor: "#877ade",
      activeBorderColor: "#5142c7",
      activeShadow: "0 0 0 3px rgba(81, 66, 199, 0.14)",
    },
    Button: {
      defaultColor: "#243450",
      defaultBg: "#ffffff",
      defaultBorderColor: "#cfd7e6",
      defaultHoverColor: "#5142c7",
      defaultHoverBorderColor: "#877ade",
      defaultHoverBg: "#ffffff",
      defaultActiveColor: "#372997",
      defaultActiveBorderColor: "#5142c7",
      defaultActiveBg: "#eef0ff",
      defaultShadow: "none",
      primaryShadow: "none",
      fontWeight: 500,
    },
  },
};

export function UiProvider({ children }: { children: ReactNode }) {
  return <ConfigProvider
    locale={zhCN}
    theme={uiTheme}
    select={{ variant: "outlined", suffixIcon: <ChevronDown size={14} aria-hidden="true" />, classNames: { popup: { root: "uiSelectPopup" } } }}
  >{children}<InteractionFeedback /></ConfigProvider>;
}
