import React from 'react';
import { ReactWidget } from '@jupyterlab/ui-components';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';
import { CopyButton } from './CopyToClipboard';

export interface IDeviceIdentifierProps {
  device: RadiaCode;
}

export default function DeviceIdentifier({ device }: IDeviceIdentifierProps) {
  const info = useDeviceInfo(device, 200);

  return info.connected === true ? (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        fontSize: '12px',
        padding: '0 10px'
      }}
    >
      <span className="device-identifier-label">ID:</span>
      <span>{device.native.id}</span>
      <CopyButton
        textToCopy={device.native.id}
        title="Copy the device ID to the clipboard"
      />
    </div>
  ) : (
    <div style={{ width: '230px' }}> </div>
  );
}

export class DeviceIdentifierWidget extends ReactWidget {
  public device: RadiaCode;

  constructor(device: RadiaCode) {
    super();
    this.device = device;
  }

  render() {
    return <DeviceIdentifier device={this.device} />;
  }
}
