# Privacy Policy for QR Studio

Last updated: 2026-11-26

QR Studio is a browser extension for creating, customizing, and decoding QR codes locally on your device. Your privacy is fundamental to how the extension works: QR Studio operates offline and does not collect, sell, or transmit your personal data.

## What Data Is Processed

QR Studio only processes the inputs you explicitly provide or select in your browser:

- Text, URLs, Wi-Fi credentials, vCard contact fields, email/SMS details, VietQR payment details, and batch CSV lines entered into the QR generator.
- Optional logo images you upload for embedding in a QR code.
- Image files, clipboard images, web page images, or screen regions you explicitly choose to scan for QR codes.

All QR code generation, styling, contrast checking, and image decoding happen locally inside your browser. None of this content is sent to the developer or any third-party server.

## How Data Is Stored

- **Local preferences and history:** Your preferences (Language: Auto / English / Vietnamese, Default export format: PNG / SVG, Default PNG size: 256 / 512 / 1024 / 2048 px, and Default error correction: L / M / Q / H) and your recent created/scanned QR history are stored strictly on your device using local browser extension storage (`chrome.storage.local`). QR Studio does not use `chrome.storage.sync`, so your settings and history are not synced to remote cloud servers by the extension.
- **Temporary session handoff:** When you capture a screen region or send text from the popup to the Studio page, temporary handoff data is held in ephemeral session storage (`chrome.storage.session`) only for that action and cleared automatically once consumed.

## Network Requests and Third-Party Services

- QR Studio has no backend servers and does not use cookies, analytics, telemetry, crash reporting, advertising SDKs, or external APIs.
- When you right-click an image on a web page and choose to decode its QR code, the browser reads that image locally to decode its pixels. No tracking or user data is attached or sent to any external service by QR Studio.

## Data Sharing

QR Studio does not share, sell, rent, or transfer any user data to third parties.

## Data Retention and Deletion

Local preferences and saved QR history remain only on your device until you delete them or uninstall the extension. You can:

- Delete individual history entries or clear unpinned history from the History tab at any time.
- Remove all stored extension data by uninstalling QR Studio from Chrome.

## Changes to This Policy

If QR Studio's data practices ever change, this Privacy Policy will be updated and the "Last updated" date at the top of this page will be revised before any update is published.

## Contact

If you have questions about this Privacy Policy or QR Studio, contact:

khanhnkq.24itb@vku.udn.vn
