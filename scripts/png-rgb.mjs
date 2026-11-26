import zlib from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function readPngHeader(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature');
  }
  const chunkType = buffer.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') {
    throw new Error(`Expected IHDR chunk, found ${chunkType}`);
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
  };
}

/**
 * Decodes an 8-bit PNG (RGB or RGBA) and re-encodes it as a 24-bit RGB PNG
 * (`colorType = 2`, no alpha channel) for Chrome Web Store screenshot compliance.
 */
export function toOpaqueRgb24Png(pngBuffer, matte = [250, 250, 250]) {
  const header = readPngHeader(pngBuffer);
  if (header.bitDepth !== 8 || (header.colorType !== 6 && header.colorType !== 2)) {
    throw new Error(
      `Unsupported PNG format (bitDepth=${header.bitDepth}, colorType=${header.colorType})`,
    );
  }

  const idatChunks = [];
  let offset = 8;
  while (offset < pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = header.colorType === 6 ? 4 : 3;
  const srcStride = header.width * bpp;
  const prevRow = Buffer.alloc(srcStride);
  const curRow = Buffer.alloc(srcStride);
  const rgbRows = Buffer.alloc(header.height * (1 + header.width * 3));

  for (let y = 0; y < header.height; y += 1) {
    const srcRowStart = y * (1 + srcStride);
    const filter = inflated[srcRowStart];
    for (let x = 0; x < srcStride; x += 1) {
      const raw = inflated[srcRowStart + 1 + x];
      const left = x >= bpp ? curRow[x - bpp] : 0;
      const up = prevRow[x];
      const upLeft = x >= bpp ? prevRow[x - bpp] : 0;

      if (filter === 0) curRow[x] = raw;
      else if (filter === 1) curRow[x] = (raw + left) & 0xff;
      else if (filter === 2) curRow[x] = (raw + up) & 0xff;
      else if (filter === 3) curRow[x] = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) curRow[x] = (raw + paeth(left, up, upLeft)) & 0xff;
      else throw new Error(`Unsupported PNG scanline filter: ${filter}`);
    }

    const dstRowStart = y * (1 + header.width * 3);
    rgbRows[dstRowStart] = 0;
    for (let px = 0; px < header.width; px += 1) {
      const s = px * bpp;
      const d = dstRowStart + 1 + px * 3;
      if (bpp === 4) {
        const a = curRow[s + 3] / 255;
        rgbRows[d] = Math.round(curRow[s] * a + matte[0] * (1 - a));
        rgbRows[d + 1] = Math.round(curRow[s + 1] * a + matte[1] * (1 - a));
        rgbRows[d + 2] = Math.round(curRow[s + 2] * a + matte[2] * (1 - a));
      } else {
        rgbRows[d] = curRow[s];
        rgbRows[d + 1] = curRow[s + 1];
        rgbRows[d + 2] = curRow[s + 2];
      }
    }
    curRow.copy(prevRow);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(header.width, 0);
  ihdr.writeUInt32BE(header.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // 24-bit RGB, no alpha
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rgbRows, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}
