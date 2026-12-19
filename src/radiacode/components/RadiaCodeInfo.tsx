import React from 'react';
import { RadiaCode } from '../radiacode';
import RealTimeReadings from './RealTimeReadings';
import DeviceInfoCard from './DeviceInfoCard';

/**
 * The RadiaCode info cards shown by the notebook widget: live readings
 * and device information, without any controls operating the device.
 */
export default function RadiaCodeInfo({ radioCode }: { radioCode: RadiaCode }) {
  return (
    <div className="jp-radiacode-widget-view">
      <div className="dashboard">
        <div className="dashboard-row">
          <RealTimeReadings device={radioCode} />
          <DeviceInfoCard device={radioCode} />
        </div>
      </div>
    </div>
  );
}
