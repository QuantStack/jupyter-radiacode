import React from 'react';
import { ReactWidget } from '@jupyterlab/ui-components';
import { Menu } from '@lumino/widgets';
import { CommandRegistry } from '@lumino/commands';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';
import ColoredCircleWithText from './ColoredCircleWithText';

export const connectRadiaCode = 'jupyter-radiacode:connect-radiacode';
export const disconnectRadiaCode = 'jupyter-radiacode:disconnect-radiacode';

export interface IConnectionStatusProps {
  device: RadiaCode;
}

export default function ConnectionStatus({ device }: IConnectionStatusProps) {
  const info = useDeviceInfo(device, 200);

  return info.connected ? (
    <ColoredCircleWithText color={'green'} text={''} />
  ) : (
    <ColoredCircleWithText color={'red'} text={''} />
  );
}

export class ConnectionStatusWidget extends ReactWidget {
  public device: RadiaCode;
  public menu: Menu;

  constructor(device: RadiaCode, commands: CommandRegistry) {
    super();
    this.device = device;
    const deviceID = this.device.native.id;

    this.menu = new Menu({ commands });
    this.menu.addItem({
      command: disconnectRadiaCode,
      args: { deviceID }
    });
    this.menu.addItem({
      command: connectRadiaCode,
      args: { deviceID }
    });
    this.menu.addClass('connection-status-menu');
  }

  openMenu(event: React.MouseEvent<HTMLDivElement>) {
    if (this.menu && typeof this.menu.isVisible !== 'undefined') {
      this.menu.open(event.clientX, event.clientY);
    } else {
      console.error('Menu or isVisible property is undefined');
    }
  }

  render() {
    return (
      <div
        title="Open Connection Status Menu"
        onClick={event => this.openMenu(event)}
        className="connection-status-button"
      >
        <ConnectionStatus device={this.device} />
      </div>
    );
  }
}
