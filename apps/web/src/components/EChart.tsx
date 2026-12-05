import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';

interface EChartProps {
  option: EChartsOption;
  className?: string;
  style?: React.CSSProperties;
  onChartReady?: (instance: echarts.ECharts) => void;
  onEvents?: Record<string, (params: unknown) => void>;
}

export const EChart: React.FC<EChartProps> = ({
  option,
  className = '',
  style,
  onChartReady,
  onEvents,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const eventsRef = useRef(onEvents);
  eventsRef.current = onEvents;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = echarts.init(el, undefined, { renderer: 'canvas' });
    chartRef.current = instance;
    onChartReady?.(instance);

    const observer = new ResizeObserver(() => {
      instance.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const instance = chartRef.current;
    if (!instance || !onEvents) return;

    const entries = Object.entries(onEvents);
    const wrapped = entries.map(([eventName, handler]) => {
      const fn = (params: unknown) => handler(params);
      instance.on(eventName, fn);
      return [eventName, fn] as const;
    });

    return () => {
      for (const [eventName, fn] of wrapped) {
        instance.off(eventName, fn);
      }
    };
  }, [onEvents]);

  useEffect(() => {
    if (chartRef.current) {
      chartRef.current.setOption(option, { notMerge: true });
    }
  }, [option]);

  return <div ref={containerRef} className={className} style={style} />;
};
