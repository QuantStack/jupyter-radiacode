/* Distributed under the terms of the Modified BSD License.

# This file comes from https://github.com/jupyter-robotics/ipylgbst and has been adapted for the current extension
#
# It is licensed under the following license:
#
# BSD License

Copyright (c) Dr Thorsten Beier

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
*/
import React from 'react';
import {
  DOMWidgetModel,
  DOMWidgetView,
  ISerializers
} from '@jupyter-widgets/base';
import { MODULE_NAME, MODULE_VERSION } from './version';
import {
  IBluetoothManager,
  PairingInfoWidget
} from '@jupyter-bluetooth-manager/bluetooth';
import { Dialog } from '@jupyterlab/apputils';
import { radiacodeRegistryItem } from '.';
import { RadiaCode } from '../radiacode/radiacode';
import RadiaCodeWidgetView from '../radiacode/components/RadiaCodeWidgetView';
// @ts-expect-error To be fixed
import * as ReactDOMClient from 'react-dom/client';
// @ts-expect-error To be fixed
import { Root } from 'react-dom/client';

/** How often the device info is pushed to the kernel, in milliseconds. */
const PUSH_INTERVAL_MS = 500;

interface ITaskState {
  cancelled: boolean;
}

export class RadiaCodeModel extends DOMWidgetModel {
  defaults() {
    return {
      ...super.defaults(),
      _model_name: RadiaCodeModel.model_name,
      _model_module: RadiaCodeModel.model_module,
      _model_module_version: RadiaCodeModel.model_module_version,
      _view_name: RadiaCodeModel.view_name,
      _view_module: RadiaCodeModel.view_module,
      _view_module_version: RadiaCodeModel.view_module_version,
      _device_info: {},
      name: 'device1',
      identifier: ''
    };
  }

  private save_device_info() {
    const device_info = {
      polling_frame: this.polling_frame,
      ...this.radiacode.deviceInfo
    };
    // Update the frontend view.
    this.set('_device_info', device_info);

    // Push the device info to the kernel over the custom comm channel.
    // The widget state sync path is throttled by ipywidgets to one
    // in-flight message, released only by a kernel idle status
    // acknowledgment; on some stacks the acknowledgment never arrives
    // and every state update stays buffered forever. Custom messages
    // are not throttled.
    // See https://github.com/jupyter-widgets/ipywidgets/issues/4048
    try {
      this.send({ event: 'device-info', data: device_info as any });
    } catch (err) {
      // The comm is dead (kernel restart or closed comm): no kernel
      // side remains to receive device info updates, so stop the
      // polling loop instead of failing on every tick.
      console.warn(
        'Stopping device info polling: cannot send to the kernel',
        err
      );
      this.stop_polling = true;
    }
  }

  poll() {
    this.polling_frame += 1;
    this.save_device_info();
  }

  polling() {
    // The polling loop must survive exceptions (e.g. a failed render of
    // the device info view): a single unhandled error would otherwise
    // stop the `_device_info` updates and hang every task awaiting a
    // device info change.
    try {
      this.poll();
    } catch (err) {
      console.error('Device info polling failed', err);
    }
    if (!this.stop_polling) {
      this.polling_is_running = true;
      setTimeout(this.polling.bind(this), PUSH_INTERVAL_MS);
    } else {
      this.polling_is_running = false;
    }
  }

  initialize(attributes: any, options: any) {
    super.initialize(attributes, options);
    const name: string = this.get('name');
    console.log(`initialize with name=${name}`);

    this.on('msg:custom', async (content: any) => {
      switch (content.event) {
        case 'start-task': {
          console.log(`Received ${content.task_type} task`);
          const taskState: ITaskState = { cancelled: false };
          this.tasks.set(content.task_uuid, taskState);
          try {
            const result = await this.runTask(content, taskState);
            if (taskState.cancelled) {
              this.send({
                event: 'task-cancelled',
                task_uuid: content.task_uuid,
                task_type: content.task_type
              });
            } else {
              this.send({
                event: 'task-finished',
                task_uuid: content.task_uuid,
                task_type: content.task_type,
                result: result ?? null
              });
            }
          } catch (err) {
            console.error(
              'task failed for',
              content.task_uuid,
              content.task_type,
              err
            );
            try {
              this.send({
                event: 'task-failed',
                task_uuid: content.task_uuid,
                task_type: content.task_type,
                error: String(err)
              });
            } catch (e) {
              console.error(
                'failed to send failure of',
                content.task_uuid,
                content.task_type,
                e
              );
            }
          } finally {
            this.tasks.delete(content.task_uuid);
          }
          break;
        }
        case 'cancel-task': {
          try {
            const taskState = this.tasks.get(content.task_uuid);
            if (taskState) {
              // The running task is aborted; the `task-cancelled` message
              // is sent once the task promise resolves.
              taskState.cancelled = true;
            } else {
              // The task is not running or it has already finished.
              this.send({
                event: 'task-cancelled',
                task_uuid: content.task_uuid
              });
            }
          } catch (err) {
            console.error(
              'task cancel failed for',
              content.task_uuid,
              content.task_type,
              err
            );
          }
          break;
        }
      }
    });
  }

  /**
   * Run a task requested by the kernel, returning an optional result
   * payload sent back with the `task-finished` message.
   */
  private async runTask(content: any, taskState: ITaskState): Promise<any> {
    const taskType = content.task_type;
    const data = content.data ?? {};

    // Connect is always allowed if the device is not already connected.
    if (taskType === 'connect') {
      await this.connect();
      return null;
    }

    // Disconnect can also be called even if already disconnected.
    if (taskType === 'disconnect') {
      this.disconnect();
      return null;
    }

    // All other commands require a connection.
    const radiacode = this.radiacode as RadiaCode | undefined;
    if (radiacode === undefined || !radiacode.deviceInfo.connected) {
      throw new Error(
        'The RadiaCode is not connected. Connect it before sending commands.'
      );
    }

    switch (taskType) {
      case 'get-spectrum': {
        const spectrum = await radiacode.spectrum();
        if (taskState.cancelled) {
          return null;
        }
        return {
          duration: spectrum.duration,
          a0: spectrum.a0,
          a1: spectrum.a1,
          a2: spectrum.a2,
          counts: spectrum.counts
        };
      }
      case 'set-sound':
        await radiacode.setSoundOn(!!data.on);
        return null;
      case 'set-vibro':
        await radiacode.setVibroOn(!!data.on);
        return null;
      case 'beep':
        await radiacode.beep();
        return null;
      case 'reset-dose':
        await radiacode.doseReset();
        return null;
      case 'reset-spectrum':
        await radiacode.spectrumReset();
        return null;
      default:
        throw new Error(`Unknown task type: ${taskType}`);
    }
  }

  async connect() {
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
    const identifier = this.get('identifier');

    if (identifier === '') {
      // Show the pairing information while the browser device chooser
      // is open, like the connect command does.
      const body = new PairingInfoWidget(radiacodeRegistryItem.pairingInfo);
      const dialog = new Dialog({
        title: 'Pairing information',
        body: body,
        buttons: [Dialog.okButton({ label: 'Close' })]
      });
      try {
        dialog.launch();
        this.radiacode = (await RadiaCodeModel.bluetoothManager.connect(
          radiacodeRegistryItem
        )) as RadiaCode;
      } finally {
        dialog.resolve();
      }
      if (!this.radiacode) {
        // The user cancelled the device chooser without selecting a
        // device: nothing to connect to.
        return;
      }
    } else {
      const selectedDevice = RadiaCodeModel.bluetoothManager.deviceList.find(
        device => device.native.id === identifier
      );
      if (selectedDevice && selectedDevice instanceof RadiaCode) {
        this.radiacode = selectedDevice;
      }
      for (let i = 0; i < 30; i++) {
        await sleep(100);
        if (this.radiacode?.deviceInfo.connected) {
          break;
        }
      }
    }

    if (!this.polling_is_running) {
      this.polling_is_running = true;
      setTimeout(this.polling.bind(this), 200);
    }
  }

  static serializers: ISerializers = {
    ...DOMWidgetModel.serializers
    // Add any extra serializers here
  };

  disconnect() {
    console.log('disconnect');
    this.radiacode?.disconnect();
  }

  dispose() {
    console.log('remove model');
    this.stop_polling = true;
  }

  radiacode: RadiaCode;
  private tasks = new Map<string, ITaskState>();
  private polling_frame = 0;
  private polling_is_running = false;
  stop_polling = false;

  static model_name = 'RadiaCodeModel';
  static model_module = MODULE_NAME;
  static model_module_version = MODULE_VERSION;
  static view_name = 'RadiaCodeView';
  static view_module = MODULE_NAME;
  static view_module_version = MODULE_VERSION;
  static bluetoothManager: IBluetoothManager;
}

export class RadiaCodeView extends DOMWidgetView {
  private root: Root | null = null;

  async render() {
    this.el.classList.add('jupyter-react-widget');
    this.root = ReactDOMClient.createRoot(this.el);

    const model = this.model as RadiaCodeModel;

    // Listen for changes to _device_info and re-render
    this.listenTo(model, 'change:_device_info', () => {
      this.updateRender();
    });

    this.updateRender();
  }

  private updateRender() {
    const model = this.model as RadiaCodeModel;
    const radiacode = model.radiacode;
    const areDevicesConnected =
      RadiaCodeModel.bluetoothManager.deviceList.length !== 0;
    this.root?.render(
      <RadiaCodeWidgetView
        areRadiaCodesAlreadyConnected={areDevicesConnected}
        bluetoothManager={RadiaCodeModel.bluetoothManager}
        radioCode={radiacode}
      />
    );
  }

  remove() {
    this.root?.unmount();
    // Drop the reference so that a late `change:_device_info` cannot
    // render on the unmounted root ("Cannot update an unmounted root").
    this.root = null;
    // Unsubscribe the view from the model events; without this, the
    // removed view would keep reacting to device info updates.
    super.remove();
  }
}
