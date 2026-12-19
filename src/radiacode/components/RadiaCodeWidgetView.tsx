import React from 'react';
import { IBluetoothManager } from '@jupyter-bluetooth-manager/bluetooth';
import { RadiaCodeList } from './RadiaCodeList';
import RadiaCodeInfo from './RadiaCodeInfo';
import { RadiaCode } from '../radiacode';

interface IRadiaCodeViewProps {
  bluetoothManager: IBluetoothManager;
  areRadiaCodesAlreadyConnected: boolean;
  radioCode: RadiaCode | undefined;
}

export default function RadiaCodeWidgetView({
  areRadiaCodesAlreadyConnected,
  bluetoothManager,
  radioCode
}: IRadiaCodeViewProps) {
  if (areRadiaCodesAlreadyConnected === true) {
    return (
      <>
        {!radioCode ? (
          <>
            <div>
              Warning: there are already one or more RadiaCodes connected. If
              you want to use one of them, you can copy paste its ID from the
              clipboard:{' '}
            </div>
            <RadiaCodeList bluetoothManager={bluetoothManager} />
          </>
        ) : (
          <RadiaCodeInfo radioCode={radioCode} />
        )}
      </>
    );
  } else {
    return (
      <>
        {!radioCode ? (
          <div>
            Warning: there is no device connected yet. Please call the connect
            method on your widget instance.
          </div>
        ) : (
          <RadiaCodeInfo radioCode={radioCode} />
        )}
      </>
    );
  }
}
