import React from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

export interface IDeviceInfoCardProps {
  device: RadiaCode;
}

/**
 * The static device information card: serial number, firmware version,
 * battery level and configured units.
 */
export default function DeviceInfoCard({ device }: IDeviceInfoCardProps) {
  const info = useDeviceInfo(device);

  return (
    <div className="dashboard-card">
      <h2>Device information</h2>
      <table className="device-info-table">
        <tbody>
          <tr>
            <td>Status</td>
            <td>{info.connected ? 'Connected' : 'Disconnected'}</td>
          </tr>
          <tr>
            <td>Serial number</td>
            <td>{info.serialNumber || '—'}</td>
          </tr>
          <tr>
            <td>Firmware</td>
            <td>{info.firmwareVersion || '—'}</td>
          </tr>
          <tr>
            <td>Battery</td>
            <td>
              {info.batteryLevel === null
                ? '—'
                : `${info.batteryLevel.toFixed(0)} %`}
            </td>
          </tr>
          <tr>
            <td>Dose rate unit</td>
            <td>{info.doseRateUnit}</td>
          </tr>
          <tr>
            <td>Count rate unit</td>
            <td>{info.countRateUnit}</td>
          </tr>
          <tr>
            <td>Device ID</td>
            <td style={{ wordBreak: 'break-all' }}>{device.native.id}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
