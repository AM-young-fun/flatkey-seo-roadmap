"use client";

import { ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { ThemeConfig } from "antd";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { InteractionFeedback } from "./InteractionFeedback";

export const uiTheme: ThemeConfig = {
  token: {
    colorPrimary: "#7024f4",
    colorInfo: "#7024f4",
    colorPrimaryHover: "#5920c5",
    colorPrimaryActive: "#4b1c9f",
    colorText: "#3b3a42",
    colorTextSecondary: "#656570",
    colorTextPlaceholder: "#84818d",
    colorTextDisabled: "#98959f",
    colorBorder: "#d9d6df",
    colorBorderSecondary: "#e5e3e9",
    colorBgContainer: "#ffffff",
    colorBgElevated: "#ffffff",
    colorBgContainerDisabled: "#f4f3f6",
    controlHeight: 36,
    borderRadius: 4,
    fontSize: 13,
    fontFamily: "'Flatkey Subpage Geist', Arial, 'PingFang SC', 'Microsoft YaHei', 'Yu Gothic', Meiryo, sans-serif",
    controlOutline: "rgba(112, 36, 244, 0.12)",
    controlOutlineWidth: 3,
    controlItemBgHover: "#f8f6fc",
    controlItemBgActive: "#f6f3ff",
    controlItemBgActiveHover: "#ede6fc",
    boxShadowSecondary: "0 8px 24px rgba(18, 11, 31, 0.10)",
  },
  components: {
    Select: {
      selectorBg: "#ffffff",
      hoverBorderColor: "#bba3ef",
      activeBorderColor: "#7024f4",
      activeOutlineColor: "rgba(112, 36, 244, 0.12)",
      optionSelectedBg: "#f6f3ff",
      optionSelectedColor: "#7024f4",
      optionSelectedFontWeight: 500,
      optionActiveBg: "#f8f6fc",
      optionPadding: "9px 12px",
      optionHeight: 38,
      optionFontSize: 13,
      optionLineHeight: "20px",
      zIndexPopup: 1200,
    },
    Input: {
      paddingInline: 12,
      inputFontSize: 13,
      hoverBorderColor: "#bba3ef",
      activeBorderColor: "#7024f4",
      activeShadow: "0 0 0 3px rgba(112, 36, 244, 0.12)",
      hoverBg: "#ffffff",
      activeBg: "#ffffff",
    },
    InputNumber: {
      paddingInline: 12,
      hoverBorderColor: "#bba3ef",
      activeBorderColor: "#7024f4",
      activeShadow: "0 0 0 3px rgba(112, 36, 244, 0.12)",
    },
    Button: {
      defaultColor: "#3b3a42",
      defaultBg: "#ffffff",
      defaultBorderColor: "#d9d6df",
      defaultHoverColor: "#7024f4",
      defaultHoverBorderColor: "#bba3ef",
      defaultHoverBg: "#ffffff",
      defaultActiveColor: "#4b1c9f",
      defaultActiveBorderColor: "#7024f4",
      defaultActiveBg: "#f6f3ff",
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
