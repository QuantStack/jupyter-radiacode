# ipyradiacode

[![ipyradiacode](https://img.shields.io/badge/notebook-link-e2d610?logo=jupyter&logoColor=white)](https://notebook.link/github/QuantStack/jupyter-radiacode/lab/?path=examples/introduction.ipynb)

A JupyterLab extension to connect to a [RadiaCode](https://www.radiacode.com/) radiation detector and spectrometer over Bluetooth, built on top of the [jupyter-bluetooth-manager](https://github.com/QuantStack/jupyter-bluetooth-manager).

It provides:

- a **RadiaCode control panel** in JupyterLab (live dose rate and count rate readings, device information, device controls, and an energy spectrum chart),
- an **ipywidget** (`RadiaCodeWidget`) to drive the device from a notebook kernel: connect, read the live measurements, acquire the energy spectrum, and toggle the device sound/vibration.

The RadiaCode BLE protocol implemented here is ported from the reverse-engineered protocol of the [cdump/radiacode](https://github.com/cdump/radiacode) Python library and the [mkgeiger/RadiaCode](https://github.com/mkgeiger/RadiaCode) Arduino library.

## Requirements

- JupyterLab >= 4.0.0
- [jupyter-bluetooth-manager](https://github.com/QuantStack/jupyter-bluetooth-manager) >= 0.3.2
- A RadiaCode-10x device with firmware >= 4.8
- A browser with Web Bluetooth support (Chrome or Edge)

## Install

To install the extension, execute:

```bash
pip install ipyradiacode
```

## Usage

### The JupyterLab panel

Open the launcher, click the "RadiaCode" tile, and pick your device in the
browser device chooser (turn the device on and enable Bluetooth in its menu
first). The panel shows the live dose rate and count rate, the device
information, controls (sound, vibration, beep, dose and spectrum resets) and
an energy spectrum chart.

### The notebook widget

```python
from ipyradiacode import RadiaCodeWidget

widget = RadiaCodeWidget()

# Connect (opens the browser device chooser on first call)
await widget.connect()

# Live readings
print("Dose rate:", await widget.get_dose_rate_async(), widget.dose_rate_unit)
print("Count rate:", await widget.get_count_rate_async(), widget.count_rate_unit)
print("Temperature:", await widget.get_temperature_async(), "°C")
print("Battery:", await widget.get_battery_level_async(), "%")

# Energy spectrum
spectrum = await widget.get_spectrum_async()
print("Live time:", spectrum["duration"], "s")
print("Counts:", spectrum["counts"])

# Device controls
widget.set_sound(False)
widget.beep()
```

See [examples/introduction.ipynb](examples/introduction.ipynb) for a complete
example.

## Uninstall

To remove the extension, execute:

```bash
pip uninstall ipyradiacode
```

## Contributing

If you would like to contribute to this extension, please refer to the [Contributing Guide](CONTRIBUTING.md).

## License

This project is licensed under the BSD-3-Clause license. Parts of the
protocol implementation are ported from the MIT-licensed
[cdump/radiacode](https://github.com/cdump/radiacode) and
[mkgeiger/RadiaCode](https://github.com/mkgeiger/RadiaCode) projects, and from
the BSD-licensed [ipylgbst](https://github.com/jupyter-robotics/ipylgbst)
project.
