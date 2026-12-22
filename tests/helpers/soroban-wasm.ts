const WASM_HEADER = Buffer.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
]);

function encodeUleb128(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value >>> 0;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) {
      byte |= 0x80;
    }
    bytes.push(byte);
  } while (remaining !== 0);
  return Buffer.from(bytes);
}

function uleb128Length(value: number): number {
  let length = 1;
  let remaining = value >>> 7;
  while (remaining !== 0) {
    length += 1;
    remaining >>>= 7;
  }
  return length;
}

function customSection(name: string, data: Buffer): Buffer {
  const nameBytes = Buffer.from(name, 'utf8');
  const payload = Buffer.concat([
    encodeUleb128(nameBytes.length),
    nameBytes,
    data,
  ]);
  return Buffer.concat([
    Buffer.from([0x00]),
    encodeUleb128(payload.length),
    payload,
  ]);
}

const MINIMAL_SOROBAN_WASM = Buffer.concat([
  WASM_HEADER,
  customSection('contractspecv0', Buffer.from([0x00])),
  customSection('contractenvmetav0', Buffer.from([0x00])),
]);

export function createValidSorobanWasmBytes(targetSize?: number): Buffer {
  if (targetSize === undefined) {
    return Buffer.from(MINIMAL_SOROBAN_WASM);
  }
  if (targetSize < MINIMAL_SOROBAN_WASM.length) {
    throw new RangeError(
      `Target Wasm size ${targetSize} is smaller than the minimal Soroban fixture ${MINIMAL_SOROBAN_WASM.length}.`,
    );
  }
  if (targetSize === MINIMAL_SOROBAN_WASM.length) {
    return Buffer.from(MINIMAL_SOROBAN_WASM);
  }

  const paddingName = 'stellarforge-padding';
  const nameBytes = Buffer.from(paddingName, 'utf8');
  let dataLength = Math.max(
    0,
    targetSize - MINIMAL_SOROBAN_WASM.length - nameBytes.length - 8,
  );

  for (let attempt = 0; attempt < 32; attempt += 1) {
    const payloadLength =
      uleb128Length(nameBytes.length) + nameBytes.length + dataLength;
    const sectionLength = 1 + uleb128Length(payloadLength) + payloadLength;
    const totalSize = MINIMAL_SOROBAN_WASM.length + sectionLength;
    if (totalSize === targetSize) {
      return Buffer.concat([
        MINIMAL_SOROBAN_WASM,
        customSection(paddingName, Buffer.alloc(dataLength)),
      ]);
    }
    if (totalSize < targetSize) {
      dataLength += targetSize - totalSize;
    } else {
      dataLength -= totalSize - targetSize;
    }
    if (dataLength < 0) {
      break;
    }
  }

  throw new RangeError(
    `Unable to build a Soroban Wasm fixture of ${targetSize} bytes.`,
  );
}

export function createGenericWasmBytes(): Buffer {
  return Buffer.from(WASM_HEADER);
}
