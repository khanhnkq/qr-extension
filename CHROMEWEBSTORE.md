# Chrome Web Store Listing — QR Studio

> Last Updated: 2026-11-26

## Store Listing

**Extension Name** [REQUIRED]
QR Studio

**Short Description** [REQUIRED]
Create, customize, and decode QR codes locally from the current page, screen region, files, and clipboard.

**Detailed Description** [REQUIRED]
QR Studio lets you generate, customize, and decode QR codes directly in your browser without sending your data to external servers.

Create custom QR codes in seconds
Generate QR codes for the current tab URL, plain text, Wi-Fi networks, vCard contacts, email messages, SMS, and VietQR bank transfers.
Customize dot and corner shapes, foreground and background colors, two-color gradients, transparent backgrounds, quiet-zone margins, error correction levels, and a centered logo image.
Review automatic contrast checks before exporting so your QR codes remain easy to scan.
Download individual QR codes as PNG or SVG files, or copy the QR image directly to your clipboard.
Open the full-page Studio to batch-generate multiple QR codes from pasted lists or CSV files and export them together in a single ZIP archive.

Scan and decode QR codes anywhere
Detect and decode QR codes displayed on the current web page with one click.
Drag to select any region of your screen and decode a QR code from the captured area, including inside PDF viewers and video frames.
Right-click any image on a page to decode its QR code, or right-click a link, selected text, or page to turn it into a QR code.
Upload or drag and drop an image file, or paste an image from your clipboard, to decode it immediately.
Review decoded content with safety warnings for unusual links, copy the result in one click, or open verified URLs directly.

Local history and conveniences
Browse recently created and scanned QR codes saved locally on your device, with search, pin/unpin, quick copy, individual entry deletion, and one-click clearing of unpinned history.
Configure extension settings including Language (Auto / English / Vietnamese), Default export format (PNG / SVG), Default PNG size (256 / 512 / 1024 / 2048 px), and Default error correction (L / M / Q / H).
Use Alt+Q to open QR Studio or Alt+Shift+Q to start a screen region scan right away.

Privacy by design
All QR generation, customization, image decoding, and history storage run locally on your device. No account is required, and the extension includes no analytics, ads, or tracking.

Support and feedback
For questions, bug reports, or privacy inquiries, contact khanhnkq.24itb@vku.udn.vn.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Create, customize, and decode QR codes locally on your device from web pages, screen regions, files, and the clipboard.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | Ready | `public/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 or 640×400 | Pending | Needed (`1280×800` or `640×400`) |
| Screenshot 2 [RECOMMENDED] | 1280×800 or 640×400 | Pending | Needed (`1280×800` or `640×400`) |
| Screenshot 3 [RECOMMENDED] | 1280×800 or 640×400 | Pending | Needed (`1280×800` or `640×400`) |
| Screenshot 4 | 1280×800 or 640×400 | Pending | Optional (`1280×800` or `640×400`) |
| Screenshot 5 | 1280×800 or 640×400 | Pending | Optional (`1280×800` or `640×400`) |
| Small Promo Tile [RECOMMENDED] | 440×280 | Pending | Optional (`440×280`) |
| Marquee Promo Tile | 1400×560 | Pending | Optional (`1400×560`) |

### Screenshot Notes
All screenshots must be `1280×800` or `640×400` PNG or JPEG images without alpha transparency before uploading to the Chrome Web Store Developer Dashboard:
1. Screenshot 1 (Required): Popup Create tab showing a styled QR code preview, template selector (URL / Wi-Fi / vCard / VietQR), and contrast badge.
2. Screenshot 2 (Recommended): Screen region snip overlay selecting a QR code on a page alongside the decoded result card.
3. Screenshot 3 (Recommended): Full-page QR Studio showing batch CSV/text input and ZIP export controls alongside live QR customization.
4. Screenshot 4 (Optional): Popup Scan and History tabs showing file/clipboard dropzone and saved local history search.

## Permissions Justification

No `host_permissions` or `optional_host_permissions` are declared in `public/manifest.json`. All page access is strictly user-initiated.

| Permission | Type | Justification |
|------------|------|---------------|
| `activeTab` | permissions | Grants temporary access to the currently active tab only when the user clicks the toolbar icon, triggers a keyboard shortcut, or selects a QR Studio context menu item. Used to prefill the current tab URL when creating a QR code, capture the visible tab for user-initiated region scanning, and display on-page scan overlays or decoded results. |
| `contextMenus` | permissions | Adds QR Studio options to the right-click menu so users can decode a QR code from an image on a page or generate a QR code directly from a link, text selection, current page, or screen region. |
| `scripting` | permissions | Injects the on-page QR scanner, screen region selection overlay, and decoded result modal into the active tab only after the user explicitly starts a scan, region snip, or context-menu action. |
| `offscreen` | permissions | Creates a temporary local document context to crop captured tab screenshots to the user-selected region and decode QR code images locally on-device without sending image data to external servers. |
| `storage` | permissions | Saves user preferences (Language: Auto / English / Vietnamese, Default export format: PNG / SVG, Default PNG size: 256 / 512 / 1024 / 2048 px, Default error correction: L / M / Q / H) and local QR history strictly on the device, plus temporary session handoff data during region snipping or opening the Studio page. |
| `clipboardWrite` | permissions | Copies generated QR code PNG images and decoded QR text to the user's clipboard when the user clicks Copy. |
| None | host_permissions | Not used. No `host_permissions` or `optional_host_permissions` are requested. |

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | N/A | No |
| Health info | No | No | N/A | No |
| Financial info | No | No | N/A | No |
| Authentication info | No | No | N/A | No |
| Personal communications | No | No | N/A | No |
| Location | No | No | N/A | No |
| Web history | No | No | N/A | No |
| User activity | No | No | N/A | No |
| Website content | No | No | N/A | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
Publish `PRIVACY.md` on GitHub Pages (or a stable public HTTPS URL) and paste the live URL here before submitting to the Chrome Web Store.

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
khanhnkq

**Contact Email** [REQUIRED]
khanhnkq.24itb@vku.udn.vn

**Support URL / Email** [RECOMMENDED]
khanhnkq.24itb@vku.udn.vn

**Homepage URL** [RECOMMENDED]
Repository / GitHub Pages URL (add before store submission)

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.0.0 | 2026-11-26 | Initial release: local QR code generation with 7 templates, custom styling and logo embedding, contrast validation, batch ZIP studio, on-page/region/file/clipboard decoding, and local history. | Draft |

## Review Notes

### Known Issues / Limitations
- Restricted browser pages (`chrome://`, `edge://`, `about:`, and Chrome Web Store pages) do not allow script injection per Chrome security policy; when triggered on PDFs or restricted viewers where page script injection is blocked, region snipping falls back to an extension snip view using the captured visible tab screenshot.
- Cross-origin images that restrict canvas pixel reading are handled via visible-tab screenshot capture or local fallback rather than bypassing browser CORS restrictions.
- UI supports English (`en`, default) and Vietnamese (`vi`).

### Rejection History
<!-- If applicable:
| Date | Reason | Fix Applied | Resubmitted |
|------|--------|-------------|-------------|
-->
