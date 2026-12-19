import React from 'react';
import { ReactWidget } from '@jupyterlab/ui-components';
import { IThemeManager } from '@jupyterlab/apputils';
import { RadiaCode } from '../radiacode';
import RealTimeReadings from './RealTimeReadings';
import DeviceInfoCard from './DeviceInfoCard';
import DeviceControls from './DeviceControls';
import SpectrumChart from './SpectrumChart';

export interface IRadiaCodePanelProps {
  device: RadiaCode;
}

export interface IRadiaCodePanelWithThemeProps {
  device: RadiaCode;
  themeManager: IThemeManager;
}

/**
 * The RadiaCode control panel content: live readings, device information,
 * controls and the energy spectrum chart.
 */
export function RadiaCodePanel({
  device,
  themeManager
}: IRadiaCodePanelWithThemeProps) {
  return (
    <div className="dashboard">
      <div className="dashboard-row">
        <RealTimeReadings device={device} />
        <DeviceInfoCard device={device} />
        <DeviceControls device={device} />
      </div>
      <div className="dashboard-row" style={{ marginTop: '16px' }}>
        <SpectrumChart device={device} />
      </div>
    </div>
  );
}

export class RadiaCodePanelWidget extends ReactWidget {
  public device: RadiaCode;
  public themeManager: IThemeManager;

  constructor(device: RadiaCode, themeManager: IThemeManager) {
    super();
    this.device = device;
    this.themeManager = themeManager;
  }

  render() {
    return (
      <RadiaCodePanel device={this.device} themeManager={this.themeManager} />
    );
  }
}
