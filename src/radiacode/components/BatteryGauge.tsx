import React from 'react';
import { ReactWidget, UseSignal } from '@jupyterlab/ui-components';
import { IThemeManager } from '@jupyterlab/apputils';
import BatteryGauge from 'react-battery-gauge';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

const batteryCustomizationLight = {
  batteryBody: {
    strokeWidth: 2,
    cornerRadius: 6,
    fill: 'none',
    strokeColor: '#111',
    width: '50px',
    padding: '0 20px'
  },
  batteryCap: {
    fill: 'none',
    strokeWidth: 2,
    strokeColor: '#111',
    cornerRadius: 2,
    capToBodyRatio: 0.4
  },
  batteryMeter: {
    fill: 'green',
    lowBatteryValue: 15,
    lowBatteryFill: 'red',
    outerGap: 1,
    noOfCells: 1,
    interCellsGap: 1
  },
  readingText: {
    lightContrastColor: '#111',
    darkContrastColor: '#fff',
    lowBatteryColor: 'red',
    fontFamily: 'Helvetica',
    fontSize: 26,
    showPercentage: true
  }
};

const batteryCustomizationDark = {
  batteryBody: {
    strokeWidth: 2,
    cornerRadius: 6,
    fill: 'none',
    strokeColor: 'white',
    width: '50px',
    padding: '0 20px'
  },
  batteryCap: {
    fill: 'none',
    strokeWidth: 2,
    strokeColor: 'white',
    cornerRadius: 2,
    capToBodyRatio: 0.4
  },
  batteryMeter: {
    fill: 'green',
    lowBatteryValue: 15,
    lowBatteryFill: 'red',
    outerGap: 1,
    noOfCells: 1,
    interCellsGap: 1
  },
  readingText: {
    lightContrastColor: '#111',
    darkContrastColor: '#fff',
    lowBatteryColor: 'red',
    fontFamily: 'Helvetica',
    fontSize: 26,
    showPercentage: true
  }
};

export interface IBatteryProps {
  device: RadiaCode;
  themeManager: IThemeManager;
}

export default function Battery({ device, themeManager }: IBatteryProps) {
  const info = useDeviceInfo(device, 200);
  const theme = themeManager.theme;

  const gauge =
    info.batteryLevel !== undefined &&
    info.batteryLevel !== null &&
    info.connected === true ? (
      <BatteryGauge
        value={info.batteryLevel}
        size={40}
        customization={
          theme && !themeManager.isLight(theme)
            ? batteryCustomizationDark
            : batteryCustomizationLight
        }
      />
    ) : (
      <div></div>
    );

  if (theme) {
    return (
      <UseSignal signal={themeManager.themeChanged}>
        {(): JSX.Element => gauge}
      </UseSignal>
    );
  }
  return gauge;
}

export class BatteryWidget extends ReactWidget {
  public device: RadiaCode;
  public themeManager: IThemeManager;

  constructor(device: RadiaCode, themeManager: IThemeManager) {
    super();
    this.device = device;
    this.themeManager = themeManager;
  }

  render() {
    return <Battery device={this.device} themeManager={this.themeManager} />;
  }
}
