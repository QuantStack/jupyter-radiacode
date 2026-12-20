import React, { useState } from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

export interface IDeviceControlsProps {
  device: RadiaCode;
}

/**
 * The device controls card: sound and vibration toggles, locator beep,
 * and dose / spectrum resets. Buttons use the JupyterLab styled button
 * classes, like the jupyter-movehub controls.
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
    <section className="dashboard-card">
      <h2 className="dashboard-card-title">Controls</h2>
      {error !== '' && <div className="dashboard-card-error">{error}</div>}
      <div className="radiacode-controls">
        <button
          type="button"
          className={`jp-mod-styled ${info.soundOn ? 'jp-mod-accept' : ''}`}
          aria-pressed={info.soundOn === true}
          disabled={disabled}
          onClick={() => run('sound', () => device.setSoundOn(!info.soundOn))}
          title="Toggle the device sound"
        >
          Sound {info.soundOn ? 'on' : 'off'}
        </button>
        <button
          type="button"
          className={`jp-mod-styled ${info.vibroOn ? 'jp-mod-accept' : ''}`}
          aria-pressed={info.vibroOn === true}
          disabled={disabled}
          onClick={() => run('vibro', () => device.setVibroOn(!info.vibroOn))}
          title="Toggle the device vibration"
        >
          Vibration {info.vibroOn ? 'on' : 'off'}
        </button>
        <button
          type="button"
          className="jp-mod-styled"
          disabled={disabled}
          onClick={() => run('beep', () => device.beep())}
          title="Make the device beep and vibrate"
        >
          Beep
        </button>
        <button
          type="button"
          className="jp-mod-styled jp-mod-warn"
          disabled={disabled}
          onClick={() => run('dose-reset', () => device.doseReset())}
          title="Reset the accumulated dose measurement"
        >
          Reset dose
        </button>
        <button
          type="button"
          className="jp-mod-styled jp-mod-warn"
          disabled={disabled}
          onClick={() => run('spectrum-reset', () => device.spectrumReset())}
          title="Reset the current spectrum measurement"
        >
          Reset spectrum
        </button>
      </div>
    </section>
  );
}
