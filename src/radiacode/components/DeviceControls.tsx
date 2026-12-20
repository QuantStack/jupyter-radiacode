import React, { useState } from 'react';
import { RadiaCode } from '../radiacode';
import { useDeviceInfo } from './useDeviceInfo';

export interface IDeviceControlsProps {
  device: RadiaCode;
}

interface IToggleRowProps {
  label: string;
  checked: boolean;
  disabled: boolean;
  title: string;
  onChange: (checked: boolean) => void;
}

/**
 * A settings row with a switch control, following the dashboard card
 * design: muted label on the left, toggle on the right.
 */
function ToggleRow({
  label,
  checked,
  disabled,
  title,
  onChange
}: IToggleRowProps) {
  return (
    <div className="device-info-row">
      <span className="dashboard-card-muted">{label}</span>
      <label className="toggle-switch" title={title}>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={event => onChange(event.target.checked)}
          aria-label={label}
        />
        <span className="toggle-slider" />
      </label>
    </div>
  );
}

/**
 * The device controls card: sound and vibration toggle switches, locator
 * beep, and dose / spectrum resets. Buttons use the JupyterLab styled
 * button classes, like the jupyter-movehub controls.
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
      <ToggleRow
        label="Sound"
        checked={info.soundOn === true}
        disabled={disabled}
        title="Toggle the device sound"
        onChange={on => run('sound', () => device.setSoundOn(on))}
      />
      <ToggleRow
        label="Vibration"
        checked={info.vibroOn === true}
        disabled={disabled}
        title="Toggle the device vibration"
        onChange={on => run('vibro', () => device.setVibroOn(on))}
      />
      <div className="radiacode-controls">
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
