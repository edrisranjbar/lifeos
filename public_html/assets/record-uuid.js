// Browser-generated record IDs, not authentication tokens.
(function (root) {
  function randomUuid() {
    const source = root.crypto;
    if (typeof source?.randomUUID === 'function') return source.randomUUID();

    // getRandomValues is available on regular HTTP in modern browsers.
    if (typeof source?.getRandomValues !== 'function') {
      throw new Error('This browser cannot generate secure record IDs. Use a current browser.');
    }
    const bytes = source.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  }

  root.lifeOsRecordUuid = randomUuid;
})(globalThis);