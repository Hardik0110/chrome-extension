# Diagnostic Telemetry Harness

A robust Chrome Extension designed to capture high-fidelity diagnostic reports for web applications.

## Features

- **Dual Capture Modes**: Snipping (selected area) and Full Screen (entire desktop).
- **Deep API Capture**: Intercepts `fetch` and `XHR` calls to record request status, method, URL, timing, payloads, and response bodies.
- **Visual Evidence**: Integrated screen capture with a clean preview UI before report generation.
- **Automated Reporting**: Generates a high-fidelity Google Doc with DevTools-inspired visualizations for Network and Console logs.
- **Master Indexing**: Automatically logs every generated report into a master Google Spreadsheet for team-wide auditability.
- **Self-Healing**: Robust background worker that auto-injects required scripts if context is invalidated.

## Installation

1. Clone this repository.
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the project directory.

## Usage

1. Click the extension icon to open the popup.
2. Select a capture mode.
3. Follow the on-screen instructions to capture your diagnostic data.
4. Review the preview and click **Generate Report**.
5. Access your new report via the link in the success dialog or your Master Google Spreadsheet.
