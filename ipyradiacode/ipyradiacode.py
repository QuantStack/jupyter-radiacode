# Distributed under the terms of the Modified BSD License.

# This file comes from https://github.com/jupyter-robotics/ipylgbst and the
# ipymovehub package, and has been adapted for the RadiaCode device.
#
# It is licensed under the following license:
#
# BSD License
#
# Copyright (c) Dr Thorsten Beier
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is
# furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all
# copies or substantial portions of the Software.

from ipywidgets import DOMWidget
from traitlets import Unicode, Dict

from ._frontend import module_name, module_version

import asyncio
import uuid


class TaskFailedError(RuntimeError):
    """
    Raised when a task fails on the frontend, e.g. when a command is
    sent while the RadiaCode is not connected.
    """

    def __init__(self, error):
        super().__init__(str(error))
        self.error = error


class Task:
    """A task that can be awaited and has a future as a private property.

    The result payload sent by the frontend with the ``task-finished``
    message is available as ``result`` once the task has completed.
    """

    def __init__(self, widget, task_uuid, task_type):
        self._future = asyncio.Future()
        self._task_uuid = task_uuid
        self._task_type = task_type
        self._widget = widget
        self.result = None

    def __await__(self):
        return self._future.__await__()

    def cancel(self):
        """Method to cancel a task."""
        self._widget.send({
            "event": "cancel-task",
            "task_uuid": self._task_uuid,
            "task_type": self._task_type
        })
        self._future.cancel()

    def _set_cancelled(self):
        self._resolve_future(cancelled=True)

    def _set_result(self, result=None):
        self.result = result
        self._resolve_future(cancelled=False)

    def _set_failed(self, error):
        """Fail the task with the error reported by the frontend.

        Like the other resolutions, the future is resolved thread-safely
        on the loop it was created on.
        """
        if self._future.done():
            return
        loop = self._future.get_loop()
        exception = TaskFailedError(error)

        def apply():
            if not self._future.done():
                self._future.set_exception(exception)

        try:
            loop.call_soon_threadsafe(apply)
        except RuntimeError:
            # The loop is closed: nothing is awaiting the task.
            pass

    def _resolve_future(self, cancelled):
        """Wake up the cell awaiting this task.

        The comm message from the frontend may be processed on another
        thread than the one running the event loop awaiting the task, so
        the future must be resolved thread-safely on the loop it was
        created on.
        """
        if self._future.done():
            return
        loop = self._future.get_loop()

        def apply():
            if not self._future.done():
                if cancelled:
                    self._future.cancel()
                else:
                    self._future.set_result("finished")

        try:
            loop.call_soon_threadsafe(apply)
        except RuntimeError:
            # The loop is closed: nothing is awaiting the task.
            pass

    def done(self):
        """Method returning True if the task has finished running."""
        return self._future.done()

    def cancelled(self):
        """Method returning True if the task was cancelled before completing successfully."""
        return self._future.cancelled()


DEFAULT_DEVICE_INFO = {
    "polling_frame": 0,
    "connected": False,
    "identifier": "",
    "serialNumber": "",
    "firmwareVersion": "",
    "doseRate": None,
    "doseRateErr": None,
    "countRate": None,
    "countRateErr": None,
    "doseRateUnit": "µSv/h",
    "countRateUnit": "cps",
    "temperature": None,
    "batteryLevel": None,
    "accumulatedDose": None,
    "soundOn": None,
    "vibroOn": None,
    "flags": 0,
    "error": "",
}


class RadiaCodeWidget(DOMWidget):
    """RadiaCode widget.

    The widget drives a RadiaCode device connected to the JupyterLab
    frontend over Bluetooth (see the jupyter-bluetooth-manager extension).
    The device info is pushed by the frontend over a custom comm channel;
    the asynchronous getters wait for a fresh device info frame before
    returning the requested value.
    """

    _model_name = Unicode("RadiaCodeModel").tag(sync=True)
    _model_module = Unicode(module_name).tag(sync=True)
    _model_module_version = Unicode(module_version).tag(sync=True)
    _view_name = Unicode("RadiaCodeView").tag(sync=True)
    _view_module = Unicode(module_name).tag(sync=True)
    _view_module_version = Unicode(module_version).tag(sync=True)
    # The device info is pushed by the frontend over the custom comm
    # channel and applied through `set_state`; echoing those updates
    # back to the frontend would be pure overhead.
    _device_info = Dict(
        DEFAULT_DEVICE_INFO, read_only=True
    ).tag(sync=True, echo_update=False)
    name = Unicode("device1").tag(sync=True)
    identifier = Unicode("").tag(sync=True)

    def __init__(self, *args, **kwargs):
        super(RadiaCodeWidget, self).__init__(*args, **kwargs)
        self.on_msg(self._handle_custom_comm_msg)
        self._pending_tasks = {}

    @property
    def connected(self):
        """Whether the RadiaCode is connected."""
        return bool(self._device_info.get("connected", False))

    @property
    def serial_number(self):
        """The device serial number, as reported by the frontend."""
        return self._device_info.get("serialNumber", "")

    @property
    def firmware_version(self):
        """The device firmware version, as reported by the frontend."""
        return self._device_info.get("firmwareVersion", "")

    def _create_task(self, task_type, data):
        task_uuid = str(uuid.uuid4())
        task = Task(widget=self, task_uuid=task_uuid, task_type=task_type)
        self._pending_tasks[task_uuid] = task

        self.send({
            "event": "start-task",
            "task_uuid": task_uuid,
            "task_type": task_type,
            "data": data
        })
        return task

    def _handle_custom_comm_msg(self, _, content, buffers):
        """Handle the comm messages received from the frontend."""
        event = content.get("event")

        # The device info is pushed by the frontend as a custom message
        # instead of the widget state sync (which is throttled to one
        # in-flight message on some stacks and can stall permanently,
        # see https://github.com/jupyter-widgets/ipywidgets/issues/4048).
        if event == "device-info":
            self.set_state({"_device_info": content.get("data", {})})
            return

        task_uuid = content.get("task_uuid")
        task = self._pending_tasks.get(task_uuid)

        if task is not None:
            if not task.done():
                if event == "task-finished":
                    task._set_result(content.get("result"))

                if event == "task-cancelled":
                    task._set_cancelled()

                if event == "task-failed":
                    task._set_failed(content.get("error", "Unknown error"))

            del self._pending_tasks[task_uuid]

    def connect(self, identifier=None):
        """Connect to a RadiaCode device.

        If `identifier` (the Bluetooth device ID) is not provided, the
        widget `identifier` trait is used; if it is empty, the browser
        device chooser is opened.
        """
        if identifier is None:
            identifier = self.identifier
        return self._create_task(task_type="connect", data={"identifier": identifier})

    def disconnect(self, identifier=None):
        """Disconnect from the RadiaCode device."""
        if identifier is None:
            identifier = self.identifier
        return self._create_task(task_type="disconnect", data={"identifier": identifier})

    async def _poll_frames(self):
        """Wait for the device info to be updated.

        The state pushed by the frontend is applied to the trait value
        even when trait change notifications are suppressed (which can
        happen on some kernels when a `hold_trait_notifications` context
        is left dangling by a cancelled comm message task), so the frame
        counter is polled directly instead of relying on trait
        observers.
        """
        last_frame = self._device_info.get("polling_frame")
        while True:
            await asyncio.sleep(1 / 60)
            current_frame = self._device_info.get("polling_frame")
            if current_frame != last_frame:
                return
            last_frame = current_frame

    async def _poll(self, timeout=10.0):
        """Wait for the device info to be updated by the frontend.

        When no fresh frame arrives within the timeout - which happens
        when the RadiaCode is not connected, since device info polling
        only starts after connecting - a TimeoutError is raised instead
        of hanging forever.
        """
        if timeout is None:
            await self._poll_frames()
            return
        try:
            await asyncio.wait_for(self._poll_frames(), timeout)
        except asyncio.TimeoutError:
            raise TimeoutError(
                f"No device info was received from the frontend within "
                f"{timeout} seconds. Is the RadiaCode connected?"
            ) from None

    async def get_dose_rate_async(self, timeout=10.0):
        """Get the current dose rate, in the device-configured unit
        (nSv/h, µSv/h or µR/h, see `dose_rate_unit`)."""
        await self._poll(timeout)
        return self._device_info["doseRate"]

    async def get_dose_rate_error_async(self, timeout=10.0):
        """Get the error of the current dose rate measurement, in percent."""
        await self._poll(timeout)
        return self._device_info["doseRateErr"]

    async def get_count_rate_async(self, timeout=10.0):
        """Get the current count rate, in the device-configured unit
        (cps or cpm, see `count_rate_unit`)."""
        await self._poll(timeout)
        return self._device_info["countRate"]

    async def get_temperature_async(self, timeout=10.0):
        """Get the device temperature, in degrees Celsius."""
        await self._poll(timeout)
        return self._device_info["temperature"]

    async def get_battery_level_async(self, timeout=10.0):
        """Get the battery charge level, in percent."""
        await self._poll(timeout)
        return self._device_info["batteryLevel"]

    async def get_accumulated_dose_async(self, timeout=10.0):
        """Get the accumulated dose, in the device-configured unit
        (nSv, µSv or µR)."""
        await self._poll(timeout)
        return self._device_info["accumulatedDose"]

    @property
    def dose_rate_unit(self):
        """The unit of the dose rate readings ('nSv/h', 'µSv/h' or 'µR/h')."""
        return self._device_info.get("doseRateUnit", "µSv/h")

    @property
    def count_rate_unit(self):
        """The unit of the count rate readings ('cps' or 'cpm')."""
        return self._device_info.get("countRateUnit", "cps")

    async def get_spectrum_async(self):
        """Acquire the current energy spectrum from the device.

        Returns a dict with the keys `duration` (live time in seconds),
        `a0`, `a1`, `a2` (the energy calibration coefficients, such that
        energy_keV = a0 + a1 * channel + a2 * channel**2) and `counts`
        (the list of counts per channel).
        """
        task = self._create_task(task_type="get-spectrum", data={})
        await task
        return task.result

    def set_sound(self, on):
        """Turn the device sound on or off."""
        return self._create_task(task_type="set-sound", data={"on": bool(on)})

    def set_vibro(self, on):
        """Turn the device vibration on or off."""
        return self._create_task(task_type="set-vibro", data={"on": bool(on)})

    def beep(self):
        """Make the device beep and vibrate (locator signal)."""
        return self._create_task(task_type="beep", data={})

    def reset_dose(self):
        """Reset the accumulated dose measurement."""
        return self._create_task(task_type="reset-dose", data={})

    def reset_spectrum(self):
        """Reset the current spectrum measurement."""
        return self._create_task(task_type="reset-spectrum", data={})
