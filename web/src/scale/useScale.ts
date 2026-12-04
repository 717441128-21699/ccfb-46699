import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 电子秤接入：
 *  - 真实秤：Web Serial（Chrome/Edge 平板），9600 8N1，持续读取并解析重量（kg）
 *  - 模拟秤：无硬件/演示时产生稳定的模拟读数
 *  - 平板上的电子秤若以键盘口/USB-HID 输出，也可直接把读数当键盘输入进重量框
 */

export type ScaleMode = 'manual' | 'serial' | 'sim';

export interface ScaleReading { kg: number; raw: string }

function parseWeightLine(line: string): number | null {
  const s = line.trim();
  if (!s) return null;
  // 常见格式： "= +12.34 kg"、"ST,GS,+0012.34kg"、"+012.345"、"12.34"
  const m = s.match(/([+-]?\d+(?:\.\d+)?)\s*(kg|千克|kgs?|g|克)?/i);
  if (!m) return null;
  let v = Number(m[1]);
  if (!Number.isFinite(v)) return null;
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'g' || unit === '克' || (!unit && v > 500)) v = v / 1000; // 克 → kg
  if (v < 0 || v > 500) return null;
  return Math.round(v * 1000) / 1000;
}

export function useScale(onReading?: (kg: number, raw: string) => void) {
  const [mode, setMode] = useState<ScaleMode>('manual');
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [reading, setReading] = useState<ScaleReading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [supported] = useState<boolean>(() => typeof navigator !== 'undefined' && !!(navigator as any).serial);

  const portRef = useRef<any>(null);
  const readerRef = useRef<any>(null);
  const keepReadingRef = useRef(false);
  const simTimerRef = useRef<number | null>(null);
  const onReadingRef = useRef(onReading);
  onReadingRef.current = onReading;

  const handleLine = useCallback((line: string) => {
    const kg = parseWeightLine(line);
    if (kg != null) {
      setReading({ kg, raw: line });
      onReadingRef.current?.(kg, line);
    }
  }, []);

  const disconnectSerial = useCallback(async () => {
    keepReadingRef.current = false;
    try { await readerRef.current?.cancel(); } catch { /* ignore */ }
    try { readerRef.current?.releaseLock?.(); } catch { /* ignore */ }
    try { await portRef.current?.close(); } catch { /* ignore */ }
    readerRef.current = null; portRef.current = null;
    setConnected(false); setMode('manual');
  }, []);

  const connectSerial = useCallback(async (baudRate = 9600) => {
    setError(null);
    const serial = (navigator as any).serial;
    if (!serial) {
      setError('当前浏览器不支持 Web Serial（请用 Chrome/Edge 打开平板网页），可改用手动输入或模拟秤');
      return;
    }
    setConnecting(true);
    try {
      const port = await serial.requestPort();
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      portRef.current = port;
      keepReadingRef.current = true;
      setMode('serial'); setConnected(true);
      const decoder = new TextDecoder();
      let buf = '';
      const readLoop = async () => {
        while (keepReadingRef.current && port.readable) {
          const reader = port.readable.getReader();
          readerRef.current = reader;
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              let idx: number;
              while ((idx = buf.search(/[\r\n]/)) >= 0) {
                const line = buf.slice(0, idx);
                buf = buf.slice(idx + 1).replace(/^[\r\n]+/, '');
                if (line.trim()) handleLine(line);
              }
            }
          } catch (e: any) {
            if (keepReadingRef.current) setError('秤读取中断：' + (e?.message || e));
          } finally {
            try { reader.releaseLock(); } catch { /* ignore */ }
          }
        }
      };
      void readLoop();
    } catch (e: any) {
      if (e?.name === 'NotFoundError') setError('未选择串口设备（已取消）');
      else setError('连接电子秤失败：' + (e?.message || e));
      setConnected(false);
    } finally {
      setConnecting(false);
    }
  }, [handleLine]);

  const startSim = useCallback(() => {
    setError(null);
    if (simTimerRef.current) window.clearInterval(simTimerRef.current);
    setMode('sim'); setConnected(true);
    let kg = 12.6;
    let tick = 0;
    simTimerRef.current = window.setInterval(() => {
      tick++;
      // 模拟一筐约 10~20kg，读数小幅抖动，偶尔稳定
      kg += (Math.sin(tick / 3) * 0.02) + (Math.random() - 0.5) * 0.03;
      kg = Math.max(6, Math.min(26, kg));
      const v = Math.round(kg * 1000) / 1000;
      const line = `ST,GS,+${v.toFixed(3)}kg`;
      setReading({ kg: v, raw: line });
      onReadingRef.current?.(v, line);
    }, 800);
  }, []);

  const stopSim = useCallback(() => {
    if (simTimerRef.current) { window.clearInterval(simTimerRef.current); simTimerRef.current = null; }
    setConnected(false); setMode('manual');
  }, []);

  const disconnect = useCallback(() => {
    stopSim();
    void disconnectSerial();
  }, [stopSim, disconnectSerial]);

  useEffect(() => () => {
    keepReadingRef.current = false;
    if (simTimerRef.current) window.clearInterval(simTimerRef.current);
    try { readerRef.current?.cancel(); } catch { /* ignore */ }
    try { portRef.current?.close(); } catch { /* ignore */ }
  }, []);

  return { supported, mode, connected, connecting, reading, error, connectSerial, disconnect, startSim, stopSim };
}
