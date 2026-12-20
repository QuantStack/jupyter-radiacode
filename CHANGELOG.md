# Changelog

<!-- <START NEW CHANGELOG ENTRY> -->

## 0.1.0

Initial release:

- RadiaCode-10x device support over Bluetooth Low Energy, built on
  jupyter-bluetooth-manager: device type registration, pairing
  instructions, launcher tile, and connect/disconnect commands
- Port of the reverse-engineered RadiaCode BLE protocol, validated
  against captured device sessions: command/response exchange over the
  vendor GATT service, data buffer record decoding (real-time, raw,
  dose-rate database, rare, dose counter, event records, multi-sample
  blocks, firmware 4.15 record sizes), and energy spectrum decoding
  (format versions 0 and 1)
- Dose rate and count rate scaled to the device-configured display
  units (nSv/h, µSv/h, µR/h, cps, cpm)
- JupyterLab control panel with the jupyter-movehub card design: live
  readings, device information with battery bar, sound and vibration
  toggle switches, beep, dose and spectrum resets, and an energy
  spectrum chart
- `RadiaCodeWidget` ipywidget (Python package `ipyradiacode`) to drive
  the device from a notebook kernel: connect, live readings, spectrum
  acquisition, and device controls
- Example notebook with live readings, spectrum plotting, and isotope
  identification: reference gamma lines from the IAEA LiveChart API,
  peak detection with scipy.signal.find_peaks, and peak matching
  displayed in standard nuclear notation (e.g. Caesium-137 (¹³⁷Cs))
- Reuse of the existing device instance when reconnecting an
  already-paired device, and tolerance of stale responses queued by
  the device

<!-- <END NEW CHANGELOG ENTRY> -->
