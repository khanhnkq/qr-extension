import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qrcode = require('qrcode-generator');

/**
 * Generates a crisp, scannable inline SVG QR code with optional centered logo badge.
 */
function buildQrSvg(text, { size = 180, fg = '#18181B', bg = '#FFFFFF', rounded = false, logoText = '' } = {}) {
  const qr = qrcode(0, logoText ? 'H' : 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const margin = 2;
  const total = count + margin * 2;
  const shapes = [];

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (!qr.isDark(r, c)) continue;
      if (logoText) {
        const centerMin = Math.floor(count * 0.34);
        const centerMax = Math.ceil(count * 0.66);
        if (r >= centerMin && r <= centerMax && c >= centerMin && c <= centerMax) {
          continue;
        }
      }
      const x = c + margin;
      const y = r + margin;
      if (rounded) {
        shapes.push(`<rect x="${x}" y="${y}" width="0.88" height="0.88" rx="0.24" fill="${fg}"/>`);
      } else {
        shapes.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${fg}"/>`);
      }
    }
  }

  let logoOverlay = '';
  if (logoText) {
    const boxSize = total * 0.28;
    const boxPos = (total - boxSize) / 2;
    logoOverlay = `
      <rect x="${boxPos}" y="${boxPos}" width="${boxSize}" height="${boxSize}" rx="1.6" fill="#0F766E"/>
      <text x="${total / 2}" y="${total / 2 + 1.5}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, Inter, sans-serif" font-size="4.4" font-weight="700" fill="#FFFFFF">${logoText}</text>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" shape-rendering="${rounded ? 'geometricPrecision' : 'crispEdges'}">
    <rect width="${total}" height="${total}" fill="${bg}"/>
    ${shapes.join('')}
    ${logoOverlay}
  </svg>`;
}

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Inter, sans-serif;
    color: #18181B;
    background: #F4F4F5;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-variant-numeric: tabular-nums; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;
    border: 1px solid #E4E4E7; background: #FFFFFF; color: #3F3F46;
  }
  .pill-teal { background: #F0FDFA; border-color: #99F6E4; color: #0F766E; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 8px 14px; border-radius: 6px; font-size: 13px; font-weight: 600;
    border: 1px solid #E4E4E7; background: #FFFFFF; color: #18181B;
  }
  .btn-primary { background: #0F766E; border-color: #0F766E; color: #FFFFFF; }
  .card {
    background: #FFFFFF; border: 1px solid #E4E4E7; border-radius: 8px;
    box-shadow: 0 18px 42px -18px rgba(24, 24, 27, 0.16);
  }
  .field-label { display: block; font-size: 11px; font-weight: 600; color: #52525B; margin-bottom: 5px; }
  .input-box {
    width: 100%; padding: 8px 10px; border-radius: 6px; border: 1px solid #D4D4D8;
    background: #FAFAFA; font-size: 13px; color: #18181B;
  }
  .brand-mark {
    width: 24px; height: 24px; border-radius: 6px; background: #0F766E;
    display: inline-flex; align-items: center; justify-content: center; color: #FFFFFF;
  }
  .canvas-grid {
    background-color: #F4F4F5;
    background-image:
      linear-gradient(to right, rgba(24,24,27,0.04) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(24,24,27,0.04) 1px, transparent 1px);
    background-size: 32px 32px;
  }
`;

function wrapPage(width, height, bodyHtml, extraCss = '') {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>${BASE_CSS}${extraCss}</style>
</head>
<body style="width:${width}px;height:${height}px;overflow:hidden;">
${bodyHtml}
</body>
</html>`;
}

const BRAND_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z"/></svg>`;

function renderBrowserChrome(url, activeIcon = true) {
  return `
    <div style="height:44px;background:#FFFFFF;border-bottom:1px solid #E4E4E7;display:flex;align-items:center;justify-content:space-between;padding:0 18px;">
      <div style="display:flex;align-items:center;gap:12px;">
        <div style="display:flex;gap:6px;">
          <span style="width:10px;height:10px;border-radius:99px;background:#E4E4E7;"></span>
          <span style="width:10px;height:10px;border-radius:99px;background:#E4E4E7;"></span>
          <span style="width:10px;height:10px;border-radius:99px;background:#E4E4E7;"></span>
        </div>
        <div class="mono" style="width:460px;padding:6px 12px;border-radius:6px;background:#F4F4F5;border:1px solid #E4E4E7;font-size:12px;color:#52525B;">${url}</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="padding:4px 10px;border-radius:6px;border:1px solid ${activeIcon ? '#0F766E' : '#E4E4E7'};background:${activeIcon ? '#F0FDFA' : '#FFFFFF'};display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:${activeIcon ? '#0F766E' : '#52525B'};">
          <span class="brand-mark" style="width:18px;height:18px;border-radius:4px;">${BRAND_SVG}</span>
          QR Studio
        </div>
      </div>
    </div>
  `;
}

function renderPopupCreateCard(qrSvg) {
  return `
    <div class="card" style="width:400px;overflow:hidden;">
      <div style="padding:10px 14px;border-bottom:1px solid #E4E4E7;display:flex;align-items:center;justify-content:space-between;background:#FFFFFF;">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="brand-mark">${BRAND_SVG}</span>
          <span style="font-size:14px;font-weight:700;letter-spacing:-0.01em;">QR Studio</span>
        </div>
        <div style="display:flex;gap:6px;">
          <span class="pill" style="font-size:11px;padding:3px 8px;">Studio</span>
          <span class="pill" style="font-size:11px;padding:3px 8px;">Settings</span>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);border-bottom:1px solid #E4E4E7;background:#FAFAFA;font-size:12px;font-weight:600;">
        <div style="padding:9px;text-align:center;color:#0F766E;background:#FFFFFF;border-bottom:2px solid #0F766E;">Create QR</div>
        <div style="padding:9px;text-align:center;color:#71717A;">Scan QR</div>
        <div style="padding:9px;text-align:center;color:#71717A;">History</div>
      </div>
      <div style="padding:14px;display:flex;flex-direction:column;gap:11px;">
        <div style="display:flex;flex-wrap:wrap;gap:5px;">
          <span class="pill pill-teal" style="padding:3px 8px;font-size:11px;">URL</span>
          <span class="pill" style="padding:3px 8px;font-size:11px;">Text</span>
          <span class="pill" style="padding:3px 8px;font-size:11px;">Wi-Fi</span>
          <span class="pill" style="padding:3px 8px;font-size:11px;">vCard</span>
          <span class="pill" style="padding:3px 8px;font-size:11px;">Email</span>
          <span class="pill" style="padding:3px 8px;font-size:11px;">SMS</span>
          <span class="pill" style="padding:3px 8px;font-size:11px;">VietQR</span>
        </div>
        <div>
          <span class="field-label">Target URL (Active Tab)</span>
          <div class="input-box mono" style="padding:6px 10px;font-size:12px;">https://docs.example.com/release-notes</div>
        </div>
        <div style="padding:12px;border:1px solid #E4E4E7;border-radius:8px;background:#FAFAFA;display:flex;flex-direction:column;align-items:center;gap:10px;">
          <div style="padding:8px;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:6px;">
            ${qrSvg}
          </div>
          <div style="display:flex;gap:8px;">
            <span class="pill pill-teal mono" style="font-size:11px;padding:3px 8px;">Contrast 15.8:1</span>
            <span class="pill mono" style="font-size:11px;padding:3px 8px;">ECC H (Logo)</span>
          </div>
          <div style="width:100%;display:grid;grid-template-columns:1.35fr 1fr 1fr 1fr;gap:6px;">
            <span class="btn btn-primary" style="padding:7px 6px;font-size:12px;white-space:nowrap;">Copy PNG</span>
            <span class="btn" style="padding:7px 6px;font-size:12px;white-space:nowrap;">PNG</span>
            <span class="btn" style="padding:7px 6px;font-size:12px;white-space:nowrap;">SVG</span>
            <span class="btn" style="padding:7px 6px;font-size:12px;white-space:nowrap;">Save</span>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-top:8px;border-top:1px solid #E4E4E7;">
          <div>
            <span class="field-label">Foreground Color</span>
            <div class="input-box mono" style="padding:6px 10px;font-size:12px;display:flex;align-items:center;gap:8px;">
              <span style="width:13px;height:13px;border-radius:4px;background:#0F766E;"></span>#0F766E
            </div>
          </div>
          <div>
            <span class="field-label">Center Logo</span>
            <div class="input-box" style="padding:6px 10px;font-size:12px;display:flex;align-items:center;justify-content:space-between;">
              <span>Brand Mark</span><span class="mono" style="color:#0F766E;font-weight:600;">24%</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function buildAllScenes() {
  const qrMain = buildQrSvg('https://docs.example.com/release-notes', { size: 146, fg: '#18181B', rounded: true, logoText: 'QR' });
  const qrMarquee = buildQrSvg('https://docs.example.com/release-notes', { size: 176, fg: '#18181B', rounded: true, logoText: 'QR' });
  const qrSnip = buildQrSvg('https://checkout.example.org/invoice/INV-2048', { size: 196, fg: '#18181B' });
  const qrSmall1 = buildQrSvg('https://app.example.com/qr-01', { size: 108, fg: '#18181B', rounded: true });
  const qrSmall2 = buildQrSvg('https://app.example.com/qr-02', { size: 108, fg: '#0F766E', rounded: true });
  const qrSmall3 = buildQrSvg('https://app.example.com/qr-03', { size: 108, fg: '#18181B', rounded: true, logoText: 'QR' });
  const qrSmall4 = buildQrSvg('https://app.example.com/qr-04', { size: 108, fg: '#0F766E', rounded: true, logoText: 'QR' });
  const qrPromo = buildQrSvg('https://chromewebstore.google.com', { size: 132, fg: '#18181B', rounded: true, logoText: 'QR' });

  const screenshot1 = wrapPage(
    1280,
    800,
    `<div class="canvas-grid" style="width:100%;height:100%;display:flex;flex-direction:column;">
      ${renderBrowserChrome('https://docs.example.com/release-notes')}
      <div style="flex:1;display:grid;grid-template-columns:1.1fr 0.9fr;gap:40px;padding:24px 64px;align-items:center;">
        <div style="display:flex;flex-direction:column;gap:22px;">
          <div style="display:flex;gap:8px;">
            <span class="pill pill-teal">100% Offline MV3</span>
            <span class="pill">Zero Tracking</span>
          </div>
          <h1 style="font-size:44px;line-height:1.1;letter-spacing:-0.03em;font-weight:800;">
            Generate custom QR codes with logo in one click.
          </h1>
          <p style="font-size:17px;line-height:1.55;color:#52525B;max-width:480px;">
            Open the popup to turn any active tab, Wi-Fi network, vCard, or VietQR transfer into a crisp PNG or SVG with automatic contrast protection.
          </p>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,220px));gap:12px;margin-top:4px;">
            <div style="padding:14px;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;">
              <div style="font-size:13px;font-weight:700;">Auto ECC Upgrade</div>
              <div style="font-size:12px;color:#52525B;margin-top:4px;">Locks Level H whenever a center logo is active.</div>
            </div>
            <div style="padding:14px;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:8px;">
              <div style="font-size:13px;font-weight:700;">PNG & Vector SVG</div>
              <div style="font-size:12px;color:#52525B;margin-top:4px;">Copy PNG directly or export up to 2048 px.</div>
            </div>
          </div>
        </div>
        <div style="display:flex;justify-content:center;">
          ${renderPopupCreateCard(qrMain)}
        </div>
      </div>
    </div>`,
  );

  const screenshot2 = wrapPage(
    1280,
    800,
    `<div style="width:100%;height:100%;display:flex;flex-direction:column;background:#FAFAFA;">
      ${renderBrowserChrome('https://portal.example.org/documents/invoice-2048.pdf')}
      <div style="position:relative;flex:1;background:#E4E4E7;display:flex;align-items:center;justify-content:center;padding:36px;">
        <div style="width:860px;height:660px;background:#FFFFFF;border:1px solid #D4D4D8;border-radius:8px;padding:40px 48px;display:flex;flex-direction:column;justify-content:space-between;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;">
            <div>
              <div class="mono" style="font-size:12px;color:#71717A;">PDF DOCUMENT VIEWER</div>
              <h2 style="font-size:26px;font-weight:700;margin-top:6px;">Invoice #INV-2048</h2>
              <p style="font-size:14px;color:#52525B;margin-top:6px;">Scan the payment QR code directly from the PDF frame.</p>
            </div>
            <span class="pill mono">Alt+Shift+Q</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:28px;border:1px solid #E4E4E7;border-radius:8px;background:#FAFAFA;">
            <div style="display:flex;flex-direction:column;gap:10px;max-width:380px;">
              <div style="font-size:14px;font-weight:600;">Screen Region Snip</div>
              <div style="font-size:13px;color:#52525B;line-height:1.5;">
                Drag across any video, PDF page, canvas, SVG, or background image to capture and decode locally.
              </div>
              <div style="display:flex;gap:8px;margin-top:4px;">
                <span class="pill pill-teal">PDF Fallback Ready</span>
                <span class="pill">High-DPI Aware</span>
              </div>
            </div>
            <div style="position:relative;padding:18px;background:#FFFFFF;border:2px solid #0F766E;border-radius:6px;box-shadow:0 0 0 9999px rgba(24,24,27,0.18);">
              ${qrSnip}
              <div class="mono" style="position:absolute;top:-30px;left:0;background:#0F766E;color:#FFFFFF;font-size:12px;font-weight:600;padding:3px 8px;border-radius:4px;">240 x 240</div>
            </div>
          </div>
          <div style="height:18px;"></div>
        </div>
        <div class="card" style="position:absolute;right:48px;bottom:42px;width:390px;padding:16px;z-index:10;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <span class="pill pill-teal">Decoded Region QR</span>
            <span class="mono" style="font-size:11px;color:#71717A;">Saved to history</span>
          </div>
          <div class="mono" style="padding:10px;background:#FAFAFA;border:1px solid #E4E4E7;border-radius:6px;font-size:12px;word-break:break-all;">
            https://checkout.example.org/invoice/INV-2048
          </div>
          <div style="display:flex;gap:8px;margin-top:12px;">
            <span class="btn btn-primary" style="flex:1;padding:7px 10px;font-size:12px;">Copy Text</span>
            <span class="btn" style="flex:1;padding:7px 10px;font-size:12px;">Open Link</span>
          </div>
        </div>
      </div>
    </div>`,
  );

  const screenshot3 = wrapPage(
    1280,
    800,
    `<div class="canvas-grid" style="width:100%;height:100%;display:flex;flex-direction:column;">
      ${renderBrowserChrome('chrome-extension://qr-studio/studio.html')}
      <div style="flex:1;padding:32px 56px;display:flex;flex-direction:column;gap:20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <h1 style="font-size:28px;font-weight:800;letter-spacing:-0.02em;">Full-Page QR Studio & Batch ZIP Generator</h1>
            <p style="font-size:14px;color:#52525B;margin-top:4px;">Import CSV or multiline URLs, apply unified logo styling, and export all PNG or SVG files in one ZIP.</p>
          </div>
          <div style="display:flex;gap:8px;">
            <span class="btn">Single Designer</span>
            <span class="btn btn-primary">Batch QR (ZIP)</span>
          </div>
        </div>
        <div style="flex:1;display:grid;grid-template-columns:420px 1fr;gap:24px;">
          <div class="card" style="padding:20px;display:flex;flex-direction:column;gap:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-size:14px;font-weight:700;">CSV / Multiline Input</span>
              <span class="pill pill-teal mono">4 valid items</span>
            </div>
            <div class="mono" style="flex:1;padding:12px;border:1px solid #D4D4D8;border-radius:6px;background:#FAFAFA;font-size:12px;line-height:1.7;color:#18181B;">
              badge-01,https://app.example.com/qr-01<br/>
              badge-02,https://app.example.com/qr-02<br/>
              badge-03,https://app.example.com/qr-03<br/>
              badge-04,https://app.example.com/qr-04
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <div>
                <span class="field-label">Format</span>
                <div class="input-box mono">SVG + PNG</div>
              </div>
              <div>
                <span class="field-label">Size</span>
                <div class="input-box mono">1024 px</div>
              </div>
            </div>
            <span class="btn btn-primary" style="width:100%;">Export 4 QR Codes as ZIP</span>
          </div>
          <div class="card" style="padding:20px;display:flex;flex-direction:column;gap:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-size:14px;font-weight:700;">Live Batch Grid Preview</span>
              <span class="pill mono">Shared Teal + Logo Style</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:14px;flex:1;">
              ${[
                ['badge-01.svg', qrSmall1],
                ['badge-02.svg', qrSmall2],
                ['badge-03.svg', qrSmall3],
                ['badge-04.svg', qrSmall4],
              ]
                .map(
                  ([label, svg]) => `
                <div style="padding:14px;border:1px solid #E4E4E7;border-radius:8px;background:#FAFAFA;display:flex;align-items:center;gap:14px;">
                  <div style="padding:6px;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:6px;">${svg}</div>
                  <div>
                    <div class="mono" style="font-size:13px;font-weight:700;">${label}</div>
                    <div class="mono" style="font-size:11px;color:#71717A;margin-top:4px;">1024 x 1024</div>
                    <span class="pill pill-teal" style="margin-top:8px;font-size:11px;padding:2px 8px;">Ready</span>
                  </div>
                </div>`,
                )
                .join('')}
            </div>
          </div>
        </div>
      </div>
    </div>`,
  );

  const screenshot4 = wrapPage(
    1280,
    800,
    `<div class="canvas-grid" style="width:100%;height:100%;display:flex;flex-direction:column;">
      ${renderBrowserChrome('https://shop.example.com/qr-checkout')}
      <div style="flex:1;display:grid;grid-template-columns:1fr 1fr;gap:40px;padding:48px 64px;align-items:center;">
        <div style="display:flex;flex-direction:column;gap:20px;">
          <span class="pill pill-teal" style="width:fit-content;">Right-Click Context Menu</span>
          <h2 style="font-size:34px;line-height:1.15;letter-spacing:-0.02em;font-weight:800;">
            Scan from web images, files, or clipboard paste.
          </h2>
          <div class="card" style="width:340px;padding:8px;display:flex;flex-direction:column;gap:4px;">
            <div style="padding:8px 12px;border-radius:6px;font-size:13px;color:#52525B;">Open image in new tab</div>
            <div style="padding:8px 12px;border-radius:6px;font-size:13px;color:#52525B;">Copy image address</div>
            <div style="height:1px;background:#E4E4E7;margin:4px 0;"></div>
            <div style="padding:8px 12px;border-radius:6px;font-size:13px;font-weight:700;background:#F0FDFA;color:#0F766E;display:flex;justify-content:space-between;">
              <span>QR Studio</span><span>›</span>
            </div>
            <div style="margin-left:14px;border-left:2px solid #99F6E4;padding-left:10px;display:flex;flex-direction:column;gap:4px;">
              <div style="padding:7px 10px;border-radius:6px;background:#0F766E;color:#FFFFFF;font-size:12px;font-weight:600;">Decode QR from this image</div>
              <div style="padding:7px 10px;border-radius:6px;font-size:12px;color:#18181B;">Create QR for this link</div>
              <div style="padding:7px 10px;border-radius:6px;font-size:12px;color:#18181B;">Scan QR from screen region</div>
            </div>
          </div>
        </div>
        <div style="display:flex;justify-content:center;">
          <div class="card" style="width:410px;overflow:hidden;">
            <div style="display:grid;grid-template-columns:repeat(3,1fr);border-bottom:1px solid #E4E4E7;background:#FAFAFA;font-size:12px;font-weight:600;">
              <div style="padding:10px;text-align:center;color:#71717A;">Create QR</div>
              <div style="padding:10px;text-align:center;color:#0F766E;background:#FFFFFF;border-bottom:2px solid #0F766E;">Scan QR</div>
              <div style="padding:10px;text-align:center;color:#71717A;">History</div>
            </div>
            <div style="padding:18px;display:flex;flex-direction:column;gap:14px;">
              <div style="padding:12px;border:1px solid #E4E4E7;border-radius:8px;background:#FAFAFA;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:13px;font-weight:700;">QR Codes on This Page</span>
                  <span class="pill pill-teal mono">2 found</span>
                </div>
                <div class="mono" style="margin-top:8px;padding:8px;background:#FFFFFF;border:1px solid #E4E4E7;border-radius:6px;font-size:12px;">
                  https://shop.example.com/pay/8841
                </div>
                <div style="display:flex;gap:8px;margin-top:8px;">
                  <span class="btn btn-primary" style="padding:6px 10px;font-size:12px;">Open Link</span>
                  <span class="btn" style="padding:6px 10px;font-size:12px;">Copy</span>
                  <span class="btn" style="padding:6px 10px;font-size:12px;">Recreate</span>
                </div>
              </div>
              <span class="btn btn-primary" style="width:100%;">Select Screen Region (Snip)</span>
              <div style="padding:20px;border:1.5px dashed #A1A1AA;border-radius:8px;text-align:center;background:#FAFAFA;">
                <div style="font-size:13px;font-weight:700;">Drop image file or press Ctrl+V</div>
                <div style="font-size:12px;color:#52525B;margin-top:4px;">Supports PNG, JPG, WebP, SVG & multi-QR images</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`,
  );

  const screenshot5 = wrapPage(
    1280,
    800,
    `<div class="canvas-grid" style="width:100%;height:100%;display:flex;flex-direction:column;">
      ${renderBrowserChrome('chrome-extension://qr-studio/popup.html')}
      <div style="flex:1;padding:36px 64px;display:flex;flex-direction:column;justify-content:center;gap:28px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-end;">
          <div>
            <h1 style="font-size:32px;font-weight:800;letter-spacing:-0.02em;">Ready-to-Use Templates & Private Local History</h1>
            <p style="font-size:15px;color:#52525B;margin-top:6px;">Generate VietQR, Wi-Fi, vCard, and link codes offline, with pinned history stored strictly on your device.</p>
          </div>
          <span class="pill pill-teal">Zero Data Collection</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:stretch;">
        <div class="card" style="padding:24px;display:flex;flex-direction:column;gap:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:16px;font-weight:700;">Built-In Smart Templates</span>
            <span class="pill pill-teal">7 Formats</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
            ${[
              ['VietQR (Napas 247)', 'Local EMVCo CRC16 bank transfers'],
              ['Wi-Fi Credentials', 'WPA/WPA2, WEP & hidden SSID'],
              ['vCard 3.0 Contact', 'Name, phone, email, org & URL'],
              ['URL, Text, Email, SMS', 'Instant 0-click tab URL prefill'],
            ]
              .map(
                ([title, desc]) => `
              <div style="padding:14px;border:1px solid #E4E4E7;border-radius:8px;background:#FAFAFA;">
                <div style="font-size:13px;font-weight:700;">${title}</div>
                <div style="font-size:12px;color:#52525B;margin-top:4px;line-height:1.4;">${desc}</div>
              </div>`,
              )
              .join('')}
          </div>
          <div style="padding:12px 14px;border:1px solid #99F6E4;background:#F0FDFA;border-radius:6px;font-size:12px;color:#0F766E;font-weight:600;">
            Privacy Guarantee: 100% offline processing. Zero data leaves your browser.
          </div>
        </div>
        <div class="card" style="padding:24px;display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:16px;font-weight:700;">Local History & Pinned Codes</span>
            <span class="pill mono">Up to 100 + Pinned</span>
          </div>
          ${[
            ['Pinned', 'Office Guest Wi-Fi', 'WIFI:T:WPA;S:StudioGuest;;'],
            ['Created', 'VietQR Invoice #42', '00020101021238540010A000000727...'],
            ['Scanned', 'Product Spec PDF', 'https://docs.example.com/spec'],
          ]
            .map(
              ([tag, title, payload]) => `
            <div style="padding:12px;border:1px solid #E4E4E7;border-radius:8px;background:#FAFAFA;display:flex;justify-content:space-between;align-items:center;gap:12px;">
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="pill ${tag === 'Pinned' ? 'pill-teal' : ''}" style="font-size:11px;padding:2px 7px;">${tag}</span>
                  <span style="font-size:13px;font-weight:700;">${title}</span>
                </div>
                <div class="mono" style="font-size:11px;color:#71717A;margin-top:5px;">${payload}</div>
              </div>
              <div style="display:flex;gap:6px;">
                <span class="btn" style="padding:5px 9px;font-size:11px;">Copy</span>
                <span class="btn" style="padding:5px 9px;font-size:11px;">Load</span>
              </div>
            </div>`,
            )
            .join('')}
        </div>
        </div>
      </div>
    </div>`,
  );

  const promoSmall = wrapPage(
    440,
    280,
    `<div class="canvas-grid" style="width:100%;height:100%;padding:24px;display:flex;align-items:center;justify-content:space-between;gap:18px;">
      <div style="display:flex;flex-direction:column;gap:10px;max-width:210px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="brand-mark">${BRAND_SVG}</span>
          <span style="font-size:16px;font-weight:800;letter-spacing:-0.01em;">QR Studio</span>
        </div>
        <div style="font-size:20px;line-height:1.2;font-weight:800;letter-spacing:-0.02em;">
          QR Code Generator & Scanner
        </div>
        <div style="font-size:12px;line-height:1.45;color:#52525B;">
          Custom logo QRs, screen region snip, PDF & file decoding.
        </div>
        <span class="pill pill-teal" style="width:fit-content;font-size:11px;">100% Offline</span>
      </div>
      <div class="card" style="padding:12px;">
        ${qrPromo}
      </div>
    </div>`,
  );

  const promoMarquee = wrapPage(
    1400,
    560,
    `<div class="canvas-grid" style="width:100%;height:100%;padding:48px 64px;display:grid;grid-template-columns:1.1fr 0.9fr;gap:48px;align-items:center;">
      <div style="display:flex;flex-direction:column;gap:18px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="brand-mark" style="width:30px;height:30px;">${BRAND_SVG}</span>
          <span style="font-size:20px;font-weight:800;letter-spacing:-0.01em;">QR Studio</span>
          <span class="pill pill-teal">Manifest V3</span>
          <span class="pill">100% Offline</span>
        </div>
        <h1 style="font-size:48px;line-height:1.08;letter-spacing:-0.03em;font-weight:800;">
          Every QR tool in one fast browser workspace.
        </h1>
        <p style="font-size:18px;line-height:1.5;color:#52525B;max-width:560px;">
          Create custom logo QR codes, VietQR, Wi-Fi, and Batch ZIP exports. Scan from web pages, PDFs, screen regions, files, or clipboard.
        </p>
        <div style="display:flex;gap:10px;margin-top:4px;">
          <span class="pill">Create with Logo</span>
          <span class="pill">Region Snip</span>
          <span class="pill">Right-Click Decode</span>
          <span class="pill">Batch CSV to ZIP</span>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div class="card" style="padding:18px;display:flex;flex-direction:column;align-items:center;gap:10px;">
          ${qrMarquee}
          <div style="font-size:13px;font-weight:700;">Custom Logo & Contrast Check</div>
        </div>
        <div class="card" style="padding:18px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
          <div>
            <span class="pill pill-teal">Screen Snip</span>
            <div style="font-size:16px;font-weight:800;margin-top:10px;">Drag to decode any QR on screen</div>
            <div style="font-size:12px;color:#52525B;margin-top:6px;line-height:1.45;">Works on webpages, PDFs, videos, canvas, and SVG elements.</div>
          </div>
          <div class="mono" style="padding:8px 10px;border-radius:6px;background:#FAFAFA;border:1px solid #E4E4E7;font-size:11px;color:#0F766E;font-weight:700;">
            Shortcut: Alt+Shift+Q
          </div>
        </div>
      </div>
    </div>`,
  );

  return [
    { filename: 'screenshot-1-create-custom-qr-1280x800.png', width: 1280, height: 800, html: screenshot1 },
    { filename: 'screenshot-2-screen-region-snip-1280x800.png', width: 1280, height: 800, html: screenshot2 },
    { filename: 'screenshot-3-batch-studio-zip-1280x800.png', width: 1280, height: 800, html: screenshot3 },
    { filename: 'screenshot-4-context-menu-file-scan-1280x800.png', width: 1280, height: 800, html: screenshot4 },
    { filename: 'screenshot-5-templates-history-offline-1280x800.png', width: 1280, height: 800, html: screenshot5 },
    { filename: 'promo-small-440x280.png', width: 440, height: 280, html: promoSmall },
    { filename: 'promo-marquee-1400x560.png', width: 1400, height: 560, html: promoMarquee },
  ];
}
