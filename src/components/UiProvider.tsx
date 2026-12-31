"use client";

import { ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import type { ThemeConfig } from "antd";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { InteractionFeedback } from "./InteractionFeedback";

export const uiTheme: ThemeConfig = {
  token: {
    colorPrimary: "#15635b",
    colorInfo: "#15635b",
    colorPrimaryHover: "#12564f",
    colorPrimaryActive: "#0c473f",
    colorText: "#314442",
    colorTextSecondary: "#526663",
    colorTextPlaceholder: "#657471",
    colorTextDisabled: "#74827f",
    colorBorder: "#cddad5",
    colorBorderSecondary: "#dbe3df",
    colorBgContainer: "#ffffff",
    colorBgElevated: "#ffffff",
    colorBgContainerDisabled: "#edf1ee",
    controlHeight: 38,
    borderRadius: 7,
    fontSize: 14,
    fontFamily: "'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', 'Yu Gothic', Meiryo, sans-serif",
    controlOutline: "rgba(21, 99, 91, 0.12)",
    controlOutlineWidth: 3,
    controlItemBgHover: "#f0f6f2",
    controlItemBgActive: "#e8f4ef",
    controlItemBgActiveHover: "#d0e8df",
    boxShadowSecondary: "0 8px 24px rgba(19, 43, 40, 0.10)",
  },
  components: {
    Select: {
      selectorBg: "#ffffff",
      hoverBorderColor: "#76ac9f",
      activeBorderColor: "#15635b",
      activeOutlineColor: "rgba(21, 99, 91, 0.12)",
      optionSelectedBg: "#e8f4ef",
      optionSelectedColor: "#15635b",
      optionSelectedFontWeight: 500,
      optionActiveBg: "#f5f7f5",
      optionPadding: "9px 12px",
      optionHeight: 38,
      optionFontSize: 13,
      optionLineHeight: "20px",
      zIndexPopup: 1200,
    },
    Input: {
      paddingInline: 12,
      inputFontSize: 13,
      hoverBorderColor: "#76ac9f",
      activeBorderColor: "#15635b",
      activeShadow: "0 0 0 3px rgba(21, 99, 91, 0.12)",
      hoverBg: "#ffffff",
      activeBg: "#ffffff",
    },
    InputNumber: {
      paddingInline: 12,
      hoverBorderColor: "#76ac9f",
      activeBorderColor: "#15635b",
      activeShadow: "0 0 0 3px rgba(21, 99, 91, 0.12)",
    },
    Button: {
      defaultColor: "#314442",
      defaultBg: "#ffffff",
      defaultBorderColor: "#cddad5",
      defaultHoverColor: "#15635b",
      defaultHoverBorderColor: "#76ac9f",
      defaultHoverBg: "#ffffff",
      defaultActiveColor: "#0c473f",
      defaultActiveBorderColor: "#15635b",
      defaultActiveBg: "#e8f4ef",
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
