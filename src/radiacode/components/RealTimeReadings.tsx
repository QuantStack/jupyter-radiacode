import React from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

export interface IRealTimeReadingsProps {
  device: RadiaCode;
}

/**
 * The live dose rate, count rate and temperature readings card.
 */
export default function RealTimeReadings({ device }: IRealTimeReadingsProps) {
  const info = useDeviceInfo(device);

  const formatValue = (value: number | null, digits = 2): string =>
    value === null ? '—' : value.toFixed(digits);

  return (
    <div className="dashboard-card">
      <h2>Real-time readings</h2>
      {info.error !== '' && <div className="reading-error">{info.error}</div>}
      <div>
        <div className="reading-label">Dose rate</div>
        <div className="reading-row">
          <span className="reading-value">{formatValue(info.doseRate, 3)}</span>
          <span className="reading-unit">{info.doseRateUnit}</span>
          {info.doseRateErr !== null && (
            <span className="reading-unit">
              ± {info.doseRateErr.toFixed(1)}%
            </span>
          )}
        </div>
      </div>
      <div>
        <div className="reading-label">Count rate</div>
        <div className="reading-row">
          <span className="reading-value">
            {formatValue(info.countRate, 1)}
          </span>
          <span className="reading-unit">{info.countRateUnit}</span>
          {info.countRateErr !== null && (
            <span className="reading-unit">
              ± {info.countRateErr.toFixed(1)}%
            </span>
          )}
        </div>
      </div>
      <div className="reading-row">
        <span className="reading-label">Temperature</span>
        <span>
          {info.temperature === null
            ? '—'
            : `${info.temperature.toFixed(1)} °C`}
        </span>
      </div>
      <div className="reading-row">
        <span className="reading-label">Accumulated dose</span>
        <span>
          {info.accumulatedDose === null
            ? '—'
            : `${info.accumulatedDose.toFixed(3)} ${info.doseRateUnit.replace(
                '/h',
                ''
              )}`}
        </span>
      </div>
    </div>
  );
}
