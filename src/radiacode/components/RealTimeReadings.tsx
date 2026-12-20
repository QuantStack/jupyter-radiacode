import React from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

export interface IRealTimeReadingsProps {
  device: RadiaCode;
}

/**
 * The live dose rate, count rate, temperature and accumulated dose
 * readings card, following the jupyter-movehub card design: muted labels
 * on the left, values on the right.
 */
export default function RealTimeReadings({ device }: IRealTimeReadingsProps) {
  const info = useDeviceInfo(device);

  const formatValue = (value: number | null, digits = 2): string =>
    value === null ? '—' : value.toFixed(digits);

  return (
    <section className="dashboard-card">
      <h2 className="dashboard-card-title">Readings</h2>
      {info.error !== '' && (
        <div className="dashboard-card-error">{info.error}</div>
      )}
      <div className="device-info-row">
        <span className="dashboard-card-muted">Dose rate</span>
        <span className="dashboard-card-text">
          {formatValue(info.doseRate, 3)} {info.doseRateUnit}
          {info.doseRateErr !== null && (
            <span className="dashboard-card-muted">
              {' '}
              ± {info.doseRateErr.toFixed(1)}%
            </span>
          )}
        </span>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Count rate</span>
        <span className="dashboard-card-text">
          {formatValue(info.countRate, 1)} {info.countRateUnit}
          {info.countRateErr !== null && (
            <span className="dashboard-card-muted">
              {' '}
              ± {info.countRateErr.toFixed(1)}%
            </span>
          )}
        </span>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Temperature</span>
        <span className="dashboard-card-text">
          {info.temperature === null
            ? '—'
            : `${info.temperature.toFixed(1)} °C`}
        </span>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Accumulated dose</span>
        <span className="dashboard-card-text">
          {info.accumulatedDose === null
            ? '—'
            : `${info.accumulatedDose.toFixed(3)} ${info.doseRateUnit.replace(
                '/h',
                ''
              )}`}
        </span>
      </div>
    </section>
  );
}
