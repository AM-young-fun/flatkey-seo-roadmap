"use client";

import { ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { ThemeConfig } from "antd";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { InteractionFeedback } from "./InteractionFeedback";

export const uiTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorBgBase: "#101113",
    colorTextBase: "#f3f4f6",
    colorTextLightSolid: "#101113",
    colorPrimary: "#bad4fc",
    colorInfo: "#bad4fc",
    colorPrimaryHover: "#dceaff",
    colorPrimaryActive: "#a4c7fb",
    colorText: "#e6e7eb",
    colorTextSecondary: "#acafb8",
    colorTextPlaceholder: "#9599a3",
    colorTextDisabled: "#878b96",
    colorBorder: "#383a40",
    colorBorderSecondary: "#303136",
    colorBgContainer: "#1b1c1f",
    colorBgElevated: "#202125",
    colorBgContainerDisabled: "#242529",
    controlHeight: 38,
    borderRadius: 7,
    fontSize: 14,
    fontFamily: "'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', 'Yu Gothic', Meiryo, sans-serif",
    controlOutline: "rgba(154, 192, 246, 0.12)",
    controlOutlineWidth: 3,
    controlItemBgHover: "#25272c",
    controlItemBgActive: "#2d323a",
    controlItemBgActiveHover: "#383e48",
    boxShadowSecondary: "0 8px 24px rgba(0, 0, 0, 0.36)",
  },
  components: {
    Select: {
      selectorBg: "#1b1c1f",
      hoverBorderColor: "#626871",
      activeBorderColor: "#bad4fc",
      activeOutlineColor: "rgba(154, 192, 246, 0.12)",
      optionSelectedBg: "#2d323a",
      optionSelectedColor: "#bad4fc",
      optionSelectedFontWeight: 500,
      optionActiveBg: "#26282d",
      optionPadding: "9px 12px",
      optionHeight: 38,
      optionFontSize: 13,
      optionLineHeight: "20px",
      zIndexPopup: 1200,
    },
    Input: {
      paddingInline: 12,
      inputFontSize: 13,
      hoverBorderColor: "#626871",
      activeBorderColor: "#bad4fc",
      activeShadow: "0 0 0 3px rgba(154, 192, 246, 0.12)",
      hoverBg: "#1b1c1f",
      activeBg: "#1b1c1f",
    },
    InputNumber: {
      paddingInline: 12,
      hoverBorderColor: "#626871",
      activeBorderColor: "#bad4fc",
      activeShadow: "0 0 0 3px rgba(154, 192, 246, 0.12)",
    },
    Button: {
      defaultColor: "#e6e7eb",
      defaultBg: "#1b1c1f",
      defaultBorderColor: "#383a40",
      defaultHoverColor: "#bad4fc",
      defaultHoverBorderColor: "#626871",
      defaultHoverBg: "#1b1c1f",
      defaultActiveColor: "#a4c7fb",
      defaultActiveBorderColor: "#bad4fc",
      defaultActiveBg: "#2d323a",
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
