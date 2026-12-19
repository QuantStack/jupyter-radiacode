import React, { useState } from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

export interface IDeviceControlsProps {
  device: RadiaCode;
}

/**
 * The device controls card: sound and vibration toggles, locator beep,
 * and dose / spectrum resets.
 */
export default function DeviceControls({ device }: IDeviceControlsProps) {
  const info = useDeviceInfo(device);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string>('');

  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(null);
    }
  };

  const disabled = !info.connected || busy !== null;

  return (
    <div className="dashboard-card">
      <h2>Controls</h2>
      {error !== '' && <div className="reading-error">{error}</div>}
      <div className="radiacode-controls">
        <button
          className={info.soundOn ? 'active' : ''}
          disabled={disabled}
          onClick={() => run('sound', () => device.setSoundOn(!info.soundOn))}
          title="Toggle the device sound"
        >
          Sound {info.soundOn ? 'on' : 'off'}
        </button>
        <button
          className={info.vibroOn ? 'active' : ''}
          disabled={disabled}
          onClick={() => run('vibro', () => device.setVibroOn(!info.vibroOn))}
          title="Toggle the device vibration"
        >
          Vibration {info.vibroOn ? 'on' : 'off'}
        </button>
        <button
          disabled={disabled}
          onClick={() => run('beep', () => device.beep())}
          title="Make the device beep and vibrate"
        >
          Beep
        </button>
        <button
          disabled={disabled}
          onClick={() => run('dose-reset', () => device.doseReset())}
          title="Reset the accumulated dose measurement"
        >
          Reset dose
        </button>
        <button
          disabled={disabled}
          onClick={() => run('spectrum-reset', () => device.spectrumReset())}
          title="Reset the current spectrum measurement"
        >
          Reset spectrum
        </button>
      </div>
    </div>
  );
}
