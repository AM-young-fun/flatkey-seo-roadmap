// Register only the chart types and components used by this dashboard.
import { init as initChart, use } from "echarts/core";
import { GraphChart, LineChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { LabelLayout } from "echarts/features";

use([GraphChart, LineChart, ScatterChart, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, CanvasRenderer, LabelLayout]);
// Keep chart labels and tooltips legible against the workspace surface.
export function init(element: Parameters<typeof initChart>[0], theme?: Parameters<typeof initChart>[1], options?: Parameters<typeof initChart>[2]) {
  return initChart(element, theme ?? {
    darkMode: true,
    backgroundColor: "transparent",
    textStyle: { color: "#acafb8" },
    legend: { textStyle: { color: "#e6e7eb" } },
    tooltip: { backgroundColor: "#222428", borderColor: "#383a40", textStyle: { color: "#f3f4f6" } },
  }, options);
}
