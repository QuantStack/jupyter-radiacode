import {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';

import { ISettingRegistry } from '@jupyterlab/settingregistry';
import RadiaCodeExtensionPlugins from './radiacode-extension';
/**
 * Initialization data for the jupyter-radiacode extension.
 */
const plugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyter-radiacode:plugin',
  description:
    'A JupyterLab extension to connect to a RadiaCode radiation detector and spectrometer.',
  autoStart: true,
  optional: [ISettingRegistry],
  activate: (
    app: JupyterFrontEnd,
    settingRegistry: ISettingRegistry | null
  ) => {
    console.log('JupyterLab extension jupyter-radiacode is activated!');

    if (settingRegistry) {
      settingRegistry
        .load(plugin.id)
        .then(settings => {
          console.log('jupyter-radiacode settings loaded:', settings.composite);
        })
        .catch(reason => {
          console.error(
            'Failed to load settings for jupyter-radiacode.',
            reason
          );
        });
    }
  }
};

export default [plugin, ...RadiaCodeExtensionPlugins];
