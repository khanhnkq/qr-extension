# QR Studio

Offline-first Manifest V3 Chrome extension for creating, customizing, and decoding QR codes directly in the browser.

## Features

- **Create & Customize QR Codes:** Instant QR code generation for the active tab URL, plain text, Wi-Fi networks, vCard 3.0 contacts, Email, SMS, and VietQR (EMVCo CRC16-CCITT), with custom colors, gradients, dot/corner styles, centered logo/favicon, and automatic contrast + ECC guardrails.
- **Multi-Source Decoding:** One-click active page DOM QR detection (`<img>`, `<canvas>`, `<svg>`), Shadow DOM Screen Region Snip (`Alt+Shift+Q`, with extension screenshot fallback for PDF viewers), file upload/drag-and-drop (PNG, JPG, WebP, SVG), and clipboard paste (`Ctrl+V` / `Cmd+V`).
- **Right-Click Context Menus:** Decode QR codes from images on a page or generate QR codes from links, selected text, and pages.
- **Full-Page Studio & Batch Export:** Bulk-generate styled QR codes from multiline lists or CSV files and export as a single `.zip` archive (PNG or SVG).
- **Local History & Privacy:** Up to 100 recent unpinned items plus unlimited pinned items stored strictly in `chrome.storage.local`. Zero network calls, zero analytics, and zero `<all_urls>` host permissions.

## Development

```bash
npm install
npm test             # Run Vitest unit & UI test suite
npm run typecheck    # Run strict TypeScript typecheck
npm run build        # Build unpacked extension into dist/
npm run pack:store   # Package Chrome Web Store archive into release/qr-studio-cws.zip
npm run generate:assets # Render 24-bit RGB store screenshots & promo tiles into store-assets/
```

## Load Unpacked in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` directory.

## Chrome Web Store & Privacy

- Store listing copy, localized metadata (`9` locales), and permission justifications: [CHROMEWEBSTORE.md](./CHROMEWEBSTORE.md)
- Privacy policy: [PRIVACY.md](./PRIVACY.md)
