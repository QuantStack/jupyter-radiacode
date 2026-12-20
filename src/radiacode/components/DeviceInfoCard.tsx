import React from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';
import ColoredCircleWithText from './ColoredCircleWithText';
import { CopyButton } from './CopyToClipboard';

export interface IDeviceInfoCardProps {
  device: RadiaCode;
}

const LOW_BATTERY_LEVEL = 15;

/**
 * The static device information card, mirroring the jupyter-movehub
 * Device card: status circle, serial number, firmware, identifier with
 * copy button, and a battery level bar.
 */
export default function DeviceInfoCard({ device }: IDeviceInfoCardProps) {
  const info = useDeviceInfo(device);

  const connected = info.connected === true;
  const batteryLevel = info.batteryLevel;
  const lowBattery = batteryLevel !== null && batteryLevel <= LOW_BATTERY_LEVEL;

  return (
    <section className="dashboard-card">
      <h2 className="dashboard-card-title">Device</h2>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Status</span>
        <ColoredCircleWithText
          color={connected ? 'green' : 'red'}
          text={connected ? 'connected' : 'disconnected'}
        />
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Serial number</span>
        <div className="device-info-value-with-copy">
          <span className="dashboard-card-text">
            {info.serialNumber || '—'}
          </span>
          {info.serialNumber !== '' && (
            <CopyButton
              textToCopy={info.serialNumber}
              title="Copy the serial number to the clipboard"
              className="device-info-copy-button"
            />
          )}
        </div>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Firmware</span>
        <span className="dashboard-card-text">
          {info.firmwareVersion || '—'}
        </span>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Identifier</span>
        <div className="device-info-value-with-copy">
          <span className="dashboard-card-text">{device.native.id}</span>
          <CopyButton
            textToCopy={device.native.id}
            title="Copy the device identifier to the clipboard"
            className="device-info-copy-button"
          />
        </div>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Battery</span>
        <span className="dashboard-card-text">
          {batteryLevel !== null ? `${batteryLevel.toFixed(0)}%` : '—'}
        </span>
      </div>
      {batteryLevel !== null && (
        <div
          className="device-info-bar"
          role="meter"
          aria-label="Battery level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={batteryLevel}
        >
          <div
            style={{
              width: `${Math.min(100, Math.max(0, batteryLevel))}%`,
              background: lowBattery ? 'var(--jp-error-color1)' : undefined
            }}
          />
        </div>
      )}
      <div className="device-info-row">
        <span className="dashboard-card-muted">Dose rate unit</span>
        <span className="dashboard-card-text">{info.doseRateUnit}</span>
      </div>
      <div className="device-info-row">
        <span className="dashboard-card-muted">Count rate unit</span>
        <span className="dashboard-card-text">{info.countRateUnit}</span>
      </div>
    </section>
  );
}
