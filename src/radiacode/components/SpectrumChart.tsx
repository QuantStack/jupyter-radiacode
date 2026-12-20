import React, { useState } from 'react';
import { RadiaCode } from '../radiacode';
import { ISpectrum } from '../protocol/types';
import { useDeviceInfo } from './useDeviceInfo';

export interface ISpectrumChartProps {
  device: RadiaCode;
}

const WIDTH = 640;
const HEIGHT = 320;
const MARGIN = { top: 16, right: 16, bottom: 40, left: 56 };

/** Channel number to energy in keV, using the quadratic calibration. */
export function channelToEnergy(
  channel: number,
  a0: number,
  a1: number,
  a2: number
): number {
  return a0 + a1 * channel + a2 * channel * channel;
}

/**
 * The spectrum card: acquires the energy spectrum from the device and
 * plots it against the calibrated energy axis.
 */
export default function SpectrumChart({ device }: ISpectrumChartProps) {
  const info = useDeviceInfo(device);
  const [spectrum, setSpectrum] = useState<ISpectrum | null>(null);
  const [logScale, setLogScale] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const acquire = async () => {
    setBusy(true);
    setError('');
    try {
      setSpectrum(await device.spectrum());
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;

  let chart: React.ReactNode = (
    <div className="dashboard-card-muted">
      No spectrum acquired yet. Click “Acquire spectrum” to read the current
      spectrum from the device.
    </div>
  );

  if (spectrum) {
    const { counts, a0, a1, a2 } = spectrum;
    const energies = counts.map((_, ch) => channelToEnergy(ch, a0, a1, a2));
    const eMin = Math.min(...energies);
    const eMax = Math.max(...energies);
    const transformY = (c: number) => (logScale ? Math.log10(1 + c) : c);
    const yValues = counts.map(transformY);
    const yMax = Math.max(...yValues, 1);

    const x = (e: number) =>
      MARGIN.left + ((e - eMin) / (eMax - eMin || 1)) * plotWidth;
    const y = (v: number) => MARGIN.top + plotHeight - (v / yMax) * plotHeight;

    const path = energies
      .map(
        (e, i) =>
          `${i === 0 ? 'M' : 'L'} ${x(e).toFixed(2)} ${y(yValues[i]).toFixed(2)}`
      )
      .join(' ');

    const xTicks = 5;
    const yTicks = 4;
    const totalCounts = counts.reduce((sum, c) => sum + c, 0);

    chart = (
      <>
        <svg
          className="spectrum-chart"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label="Energy spectrum"
        >
          <line
            className="spectrum-axis"
            x1={MARGIN.left}
            y1={MARGIN.top}
            x2={MARGIN.left}
            y2={MARGIN.top + plotHeight}
          />
          <line
            className="spectrum-axis"
            x1={MARGIN.left}
            y1={MARGIN.top + plotHeight}
            x2={MARGIN.left + plotWidth}
            y2={MARGIN.top + plotHeight}
          />
          {Array.from({ length: xTicks + 1 }, (_, i) => {
            const e = eMin + ((eMax - eMin) * i) / xTicks;
            return (
              <g key={`x-${i}`}>
                <line
                  className="spectrum-axis"
                  x1={x(e)}
                  y1={MARGIN.top + plotHeight}
                  x2={x(e)}
                  y2={MARGIN.top + plotHeight + 4}
                />
                <text
                  className="spectrum-axis-label"
                  x={x(e)}
                  y={MARGIN.top + plotHeight + 16}
                  textAnchor="middle"
                >
                  {e.toFixed(0)}
                </text>
              </g>
            );
          })}
          {Array.from({ length: yTicks + 1 }, (_, i) => {
            const v = (yMax * i) / yTicks;
            const label = logScale ? Math.pow(10, v) - 1 : v;
            return (
              <g key={`y-${i}`}>
                <line
                  className="spectrum-axis"
                  x1={MARGIN.left - 4}
                  y1={y(v)}
                  x2={MARGIN.left}
                  y2={y(v)}
                />
                <text
                  className="spectrum-axis-label"
                  x={MARGIN.left - 8}
                  y={y(v) + 3}
                  textAnchor="end"
                >
                  {label >= 100 ? label.toFixed(0) : label.toFixed(1)}
                </text>
              </g>
            );
          })}
          <text
            className="spectrum-axis-label"
            x={MARGIN.left + plotWidth / 2}
            y={HEIGHT - 6}
            textAnchor="middle"
          >
            Energy (keV)
          </text>
          <path className="spectrum-line" d={path} />
        </svg>
        <div className="dashboard-card-muted">
          Live time: {spectrum.duration.toFixed(0)} s — Total counts:{' '}
          {totalCounts} — Channels: {counts.length} — Calibration: a0=
          {a0.toFixed(3)}, a1={a1.toFixed(4)}, a2={a2.toExponential(2)}
        </div>
      </>
    );
  }

  return (
    <section className="dashboard-card">
      <h2 className="dashboard-card-title">Spectrum</h2>
      {error !== '' && <div className="dashboard-card-error">{error}</div>}
      <div className="spectrum-controls">
        <button
          type="button"
          className="jp-mod-styled jp-mod-accept"
          disabled={!info.connected || busy}
          onClick={acquire}
          title="Read the current spectrum from the device"
        >
          {busy ? 'Acquiring…' : 'Acquire spectrum'}
        </button>
        <label className="dashboard-card-muted">
          <input
            type="checkbox"
            checked={logScale}
            onChange={event => setLogScale(event.target.checked)}
          />
          Log scale
        </label>
      </div>
      {chart}
    </section>
  );
}
