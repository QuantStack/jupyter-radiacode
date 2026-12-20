import {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { ITranslator } from '@jupyterlab/translation';
import { IThemeManager, MainAreaWidget, Dialog } from '@jupyterlab/apputils';
import { closeIcon, Toolbar } from '@jupyterlab/ui-components';
import { ILauncher } from '@jupyterlab/launcher';
import {
  BluetoothManager,
  IDeviceTypeRegistryItem,
  IBluetoothManager,
  IPairingInformation,
  PairingInfoWidget
} from '@jupyter-bluetooth-manager/bluetooth';
import { RadiaCode } from '../radiacode/radiacode';
import { RADIACODE_SERVICE_UUID } from '../radiacode/protocol/types';
import { RadiaCodeIcon } from '../radiacode/icon';
import { RadiaCodePanelWidget } from '../radiacode/components/RadiaCodePanel';
import { BatteryWidget } from '../radiacode/components/BatteryGauge';
import { DeviceIdentifierWidget } from '../radiacode/components/DeviceIdentifier';
import { ConnectionStatusWidget } from '../radiacode/components/ConnectionStatus';
import ipyradiacodePlugin from './plugin';
import radiacodePairingSVG from '../../style/images/RadiaCodePairing.svg';

const radiacodePairingSVGUrl = `data:image/svg+xml;base64,${btoa(
  radiacodePairingSVG
)}`;

export const addRadiaCodeControlPanel =
  'jupyter-radiacode:add-radiacode-control-panel';
export const addRadiaCodeControlPanelFromLauncher =
  'jupyter-radiacode:add-radiacode-control-panel-from-launcher';
export const connectRadiaCode = 'jupyter-radiacode:connect-radiacode';
export const disconnectRadiaCode = 'jupyter-radiacode:disconnect-radiacode';

const radiacodePairingInfo: IPairingInformation = {
  instructions:
    'To pair the RadiaCode, turn the device on, enable Bluetooth in its menu and pick the device in the list.',
  SVGUrl: radiacodePairingSVGUrl,
  imageAlt: 'Pairing instructions for the RadiaCode device',
  imageWidth: '300px'
};

/**
 * The bluetooth manager, set by the register plugin. Used by the device
 * factory to reuse an already-connected instance.
 */
let bluetoothManagerRef: IBluetoothManager | null = null;

export const radiacodeRegistryItem: IDeviceTypeRegistryItem = {
  deviceType: 'RadiaCode',
  pairingInfo: radiacodePairingInfo,
  options: {
    acceptAllDevices: false,
    filters: [{ services: [RADIACODE_SERVICE_UUID] }],
    optionalServices: [RADIACODE_SERVICE_UUID]
  },
  createDevice: async (native: BluetoothDevice) => {
    // Reuse the existing instance when this device is already connected:
    // a second instance would share the same GATT connection but keep an
    // independent protocol state (sequence counter, response assembler,
    // polling loop), so the two instances would steal each other's
    // responses and the exchanges would fail with header mismatches.
    const existing = bluetoothManagerRef?.deviceList.find(
      (device): device is RadiaCode =>
        device instanceof RadiaCode && device.native.id === native.id
    );
    if (existing) {
      if (existing.isConnected && existing.native.gatt?.connected) {
        return existing;
      }
      // Stale instance: clean it up before creating a new one.
      existing.dispose();
    }
    const device = new RadiaCode(native);
    await device.initDevice();
    return device;
  }
};

function createContentForRadiaCodePanel(
  device: RadiaCode,
  themeManager: IThemeManager,
  app: JupyterFrontEnd
) {
  const content = new RadiaCodePanelWidget(device, themeManager);
  content.addClass('jp-radiacode-panel-content');
  const toolbar = new Toolbar();
  toolbar.addClass('jp-radiacode-panel-toolbar');
  const main = new MainAreaWidget({ content, toolbar });
  main.addClass('jp-radiacode-panel-main');
  main.toolbar.addItem(
    'connection-status',
    new ConnectionStatusWidget(device, app.commands)
  );
  toolbar.addItem('spacer', Toolbar.createSpacerItem());
  main.toolbar.addItem('device-identifier', new DeviceIdentifierWidget(device));
  main.toolbar.addItem(
    'battery-gauge',
    new BatteryWidget(device, themeManager)
  );
  main.id = 'radiacode-control-panel';
  main.title.label = 'RadiaCode';
  main.title.closable = true;
  main.title.icon = RadiaCodeIcon;
  app.shell.add(main, 'main');
}

const RadiaCodeRegisterPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyter-radiacode:radiacode-register-plugin',
  description:
    'Registers the RadiaCode device type and provides a factory to create a device.',
  requires: [IBluetoothManager],
  autoStart: true,
  activate: (
    app: JupyterFrontEnd,
    bluetoothManager: BluetoothManager
  ): void => {
    console.log('JupyterLab radiacode-register plugin is activated!');
    bluetoothManagerRef = bluetoothManager;
    bluetoothManager.deviceTypeRegistry.added.connect(
      async (sender, registryItem) => {
        console.warn(
          `New item from category ${registryItem.deviceType} is added to the deviceType registry.`
        );
      }
    );
    bluetoothManager.deviceTypeRegistry.add(radiacodeRegistryItem);
  }
};

const RadiaCodeControlPanelPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyter-radiacode:radiacode-control-panel-plugin',
  description: 'Provides the UI to display the RadiaCode state.',
  requires: [ITranslator, IBluetoothManager, IThemeManager],
  autoStart: true,
  activate: (
    app: JupyterFrontEnd,
    translator: ITranslator,
    bluetoothManager: BluetoothManager,
    themeManager: IThemeManager
  ): void => {
    console.log('JupyterLab radiacode-control-panel plugin is activated!');
    const trans = translator.load('jupyterlab');

    app.commands.addCommand(addRadiaCodeControlPanel, {
      execute: args => {
        const result = bluetoothManager.deviceList.filter(
          device => device instanceof RadiaCode
        );
        if (result) {
          const device = result[result.length - 1] as RadiaCode;
          createContentForRadiaCodePanel(device, themeManager, app);
        }
      },
      caption: trans.__('Open RadiaCode panel'),
      label: trans.__('Open RadiaCode Panel'),
      icon: RadiaCodeIcon
    });

    app.commands.addCommand(addRadiaCodeControlPanelFromLauncher, {
      execute: async args => {
        const result = bluetoothManager.deviceList.filter(
          device => device instanceof RadiaCode
        );
        if (result) {
          const device = result[result.length - 1] as RadiaCode;

          if (device) {
            createContentForRadiaCodePanel(device, themeManager, app);
          } else {
            const body = new PairingInfoWidget(
              radiacodeRegistryItem.pairingInfo
            );
            const dialog = new Dialog({
              title: 'Pairing information',
              body: body,
              buttons: [Dialog.okButton({ label: 'Close' })]
            });
            try {
              dialog.launch();
              const newDevice = (await bluetoothManager.connect(
                radiacodeRegistryItem
              )) as RadiaCode;
              if (newDevice) {
                createContentForRadiaCodePanel(newDevice, themeManager, app);
              }
              // Otherwise the user cancelled the device chooser without
              // selecting a device: nothing is opened.
            } finally {
              dialog.resolve();
            }
          }
        } else {
          throw new Error('There is no RadiaCode instance in the list.');
        }
      },
      caption: trans.__('RadiaCode'),
      label: trans.__('RadiaCode'),
      icon: RadiaCodeIcon
    });

    app.commands.addCommand(disconnectRadiaCode, {
      execute: args => {
        const selectedDevice = bluetoothManager.deviceList.find(
          device => device.native.id === (args.deviceID as string)
        );
        if (selectedDevice && selectedDevice instanceof RadiaCode) {
          bluetoothManager.disconnect(selectedDevice);
          return selectedDevice;
        } else {
          throw new Error('No device provided or device is invalid');
        }
      },
      caption: 'Disconnect RadiaCode',
      label: 'Disconnect RadiaCode',
      isEnabled: args => {
        const selectedDevice = bluetoothManager.deviceList.find(
          device => device.native.id === (args.deviceID as string)
        );
        if (
          selectedDevice &&
          selectedDevice instanceof RadiaCode &&
          selectedDevice.deviceInfo.connected
        ) {
          return true;
        } else {
          return false;
        }
      },
      icon: closeIcon
    });

    app.commands.addCommand(connectRadiaCode, {
      execute: async args => {
        const body = new PairingInfoWidget(radiacodeRegistryItem.pairingInfo);
        const dialog = new Dialog({
          title: 'Pairing information',
          body: body,
          buttons: [Dialog.okButton({ label: 'Close' })]
        });
        try {
          dialog.launch();
          const newDevice = (await bluetoothManager.connect(
            radiacodeRegistryItem
          )) as RadiaCode;
          return newDevice;
        } finally {
          dialog.resolve();
        }
      },
      caption: 'Connect RadiaCode',
      label: 'Connect RadiaCode',
      icon: RadiaCodeIcon,
      isEnabled: args => {
        const selectedDevice = bluetoothManager.deviceList.find(
          device => device.native.id === (args.deviceID as string)
        );
        if (
          selectedDevice &&
          selectedDevice instanceof RadiaCode &&
          selectedDevice.deviceInfo.connected
        ) {
          return false;
        } else {
          return true;
        }
      }
    });
  }
};

const RadiaCodeLauncherPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyter-radiacode:launcher',
  autoStart: true,
  requires: [ILauncher],
  activate: (app: JupyterFrontEnd, launcher: ILauncher) => {
    launcher.add({
      command: 'jupyter-radiacode:add-radiacode-control-panel-from-launcher',
      category: 'RadiaCode',
      rank: 1,
      args: {}
    });
  }
};

const RadiaCodeExtensionPlugins: JupyterFrontEndPlugin<any>[] = [
  RadiaCodeRegisterPlugin,
  RadiaCodeLauncherPlugin,
  RadiaCodeControlPanelPlugin,
  ipyradiacodePlugin
];
export default RadiaCodeExtensionPlugins;
