import { useEffect, useState } from 'react';
import { Poll } from '@lumino/polling';
import { RadiaCode } from '../radiacode';
import { IDeviceInfo } from '../protocol/types';

/**
 * React hook polling the device info of a RadiaCode at a fixed interval,
 * following the pattern used by the jupyter-movehub components.
 */
export function useDeviceInfo(device: RadiaCode, interval = 500): IDeviceInfo {
  const [info, setInfo] = useState<IDeviceInfo>({ ...device.deviceInfo });

  useEffect(() => {
    const poll = new Poll({
      auto: true,
      name: `radiacode-device-info-polling-${device.native.id}`,
      factory: async () => {
        setInfo({ ...device.deviceInfo });
      },
      frequency: {
        interval,
        backoff: true
      },
      standby: 'when-hidden'
    });

    poll.start();

    return () => {
      poll.dispose();
    };
  }, [device, interval]);

  return info;
}
